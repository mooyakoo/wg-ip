import { useState } from "react";

// ── IPv4 ──────────────────────────────────────────────────────
const v4ToL = ip => ip.split('.').reduce((a, b) => a * 256 + +b, 0);
const lToV4 = n => `${(n>>>24)&255}.${(n>>>16)&255}.${(n>>>8)&255}.${n&255}`;

const parseV4 = cidr => {
  const [ip, pre] = cidr.trim().split('/');
  const plen = pre != null ? +pre : 32;
  const sz = Math.pow(2, 32 - plen);
  const s = Math.floor(v4ToL(ip) / sz) * sz;
  return { s, e: s + sz - 1, v6: false };
};

const okV4 = c => {
  const [ip, pre] = c.trim().split('/');
  if (!ip) return false;
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  if (!parts.every(p => /^\d{1,3}$/.test(p) && +p >= 0 && +p <= 255)) return false;
  if (pre != null && (!/^\d+$/.test(pre) || +pre < 0 || +pre > 32)) return false;
  return true;
};

const v4Cidrs = (s, e) => {
  const out = []; let cur = s;
  while (cur <= e) {
    let sz = 1, pf = 32;
    while (pf > 0) { const ns = sz * 2; if (cur % ns !== 0 || cur + ns - 1 > e) break; sz = ns; pf--; }
    out.push(`${lToV4(cur)}/${pf}`);
    cur += sz;
    if (cur > 4294967295) break;
  }
  return out;
};

// ── IPv6 ──────────────────────────────────────────────────────
const v6Expand = ip => {
  if (ip.includes('::')) {
    const [l, r] = ip.split('::');
    const lp = l ? l.split(':') : [], rp = r ? r.split(':') : [];
    return [...lp, ...Array(8 - lp.length - rp.length).fill('0'), ...rp]
      .map(g => g.padStart(4, '0')).join(':');
  }
  return ip.split(':').map(g => g.padStart(4, '0')).join(':');
};
const v6ToB = ip => { try { return v6Expand(ip).split(':').reduce((a, g) => (a << 16n) + BigInt(parseInt(g, 16)), 0n); } catch { return null; } };
const bToV6 = n => {
  const g = [];
  for (let i = 0; i < 8; i++) { g.unshift((n & 0xffffn).toString(16)); n >>= 16n; }
  let best = null, cur = null;
  for (let i = 0; i < g.length; i++) {
    if (g[i] === '0') {
      if (!cur) cur = { s: i, l: 0 };
      cur.l++;
      if (!best || cur.l > best.l) best = { ...cur };
    } else cur = null;
  }
  if (best && best.l > 1) {
    const l = g.slice(0, best.s).join(':'), r = g.slice(best.s + best.l).join(':');
    return (l ? l + '::' : '::') + r;
  }
  return g.join(':');
};
const parseV6 = cidr => {
  const [ip, pre] = cidr.trim().split('/');
  const plen = pre != null ? +pre : 128;
  const sz = 1n << BigInt(128 - plen);
  const b = v6ToB(ip);
  if (b === null) throw new Error('invalid');
  const s = (b / sz) * sz;
  return { s, e: s + sz - 1n, v6: true };
};
const okV6 = c => { try { parseV6(c); return true; } catch { return false; } };
const v6Cidrs = (s, e) => {
  const out = []; let cur = s;
  while (cur <= e) {
    let sz = 1n, pf = 128;
    while (pf > 0) { const ns = sz * 2n; if (cur % ns !== 0n || cur + ns - 1n > e) break; sz = ns; pf--; }
    out.push(`${bToV6(cur)}/${pf}`);
    cur += sz;
  }
  return out;
};

// ── 核心运算 ──────────────────────────────────────────────────
const parseLines = text => {
  const ranges = [], errs = [];
  for (const raw of text.split(/[\n,;]+/).map(s => s.trim()).filter(s => s && !s.startsWith('#'))) {
    const isV6 = raw.includes(':') && !/^\d{1,3}\.\d/.test(raw);
    if (isV6) {
      if (okV6(raw)) { try { ranges.push(parseV6(raw)); } catch { errs.push(raw); } }
      else errs.push(raw);
    } else {
      if (okV4(raw)) ranges.push(parseV4(raw));
      else errs.push(raw);
    }
  }
  return { ranges, errs };
};

// (A - B)：从 bases 中减去 excls
const subtract = (bases, excls) => {
  let rem = [...bases];
  for (const ex of excls) {
    const next = [];
    for (const b of rem) {
      if (ex.v6 !== b.v6 || ex.e < b.s || ex.s > b.e) { next.push(b); continue; }
      const one = b.v6 ? 1n : 1;
      if (b.s < ex.s) next.push({ ...b, e: ex.s - one });
      if (b.e > ex.e) next.push({ ...b, s: ex.e + one });
    }
    rem = next;
  }
  return rem;
};

// 合并重叠/相邻区间
const mergeRanges = ranges => {
  const proc = (arr, isV6) => {
    if (!arr.length) return [];
    const sorted = [...arr].sort((a, b) => {
      if (a.s < b.s) return -1; if (a.s > b.s) return 1; return 0;
    });
    const out = [{ ...sorted[0] }];
    for (let i = 1; i < sorted.length; i++) {
      const last = out[out.length - 1];
      const cur = sorted[i];
      const one = isV6 ? 1n : 1;
      if (cur.s <= last.e + one) { if (cur.e > last.e) last.e = cur.e; }
      else out.push({ ...cur });
    }
    return out;
  };
  const v4 = ranges.filter(r => !r.v6);
  const v6 = ranges.filter(r => r.v6);
  return [...proc(v4, false), ...proc(v6, true)];
};

const toCIDRs = ranges => {
  const out = [];
  for (const r of ranges) {
    if (r.v6) out.push(...v6Cidrs(r.s, r.e));
    else out.push(...v4Cidrs(r.s, r.e));
  }
  return out;
};

// ── 预设 ──────────────────────────────────────────────────────
const PRESETS = [
  { label: '🌍 全流量走VPN', a: '0.0.0.0/0\n::/0', x: '', r: '' },
  { label: '🏠 排除私有网段', a: '0.0.0.0/0\n::/0', x: '10.0.0.0/8\n172.16.0.0/12\n192.168.0.0/16\n127.0.0.0/8\nfc00::/7\nfe80::/10', r: '' },
  { label: '🎯 排除10段但放行子网', a: '0.0.0.0/0\n::/0', x: '10.0.0.0/8\n172.16.0.0/12\n192.168.0.0/16', r: '10.0.10.0/24' },
  { label: '📦 排除RFC1918', a: '0.0.0.0/0', x: '10.0.0.0/8\n172.16.0.0/12\n192.168.0.0/16\n100.64.0.0/10\n169.254.0.0/16\n127.0.0.0/8', r: '' },
];

const mono = "'JetBrains Mono','Fira Code','Cascadia Code',monospace";

// ── 组件 ─────────────────────────────────────────────────────
export default function App() {
  const [allowed, setAllowed] = useState('0.0.0.0/0\n::/0');
  const [excluded, setExcluded] = useState('10.0.0.0/8\n172.16.0.0/12\n192.168.0.0/16');
  const [reallowed, setReallowed] = useState('10.0.10.0/24');
  const [endpoint, setEndpoint] = useState('');
  const [ipv6, setIpv6] = useState(true);
  const [result, setResult] = useState(null);
  const [errs, setErrs] = useState([]);
  const [copiedConf, setCopiedConf] = useState(false);
  const [copiedList, setCopiedList] = useState(false);

  const generate = () => {
    const { ranges: bases, errs: e1 } = parseLines(allowed);
    const { ranges: excls, errs: e2 } = parseLines(excluded);
    const { ranges: reall, errs: e3 } = parseLines(reallowed);
    // 对端地址：单个 IP 自动补 /32 或 /128
    const endpointNorm = endpoint.trim()
      ? (endpoint.trim().includes('/') ? endpoint.trim()
        : endpoint.trim().includes(':') ? endpoint.trim() + '/128'
        : endpoint.trim() + '/32')
      : '';
    const { ranges: epRanges, errs: e4 } = parseLines(endpointNorm);
    setErrs([...e1, ...e2, ...e3, ...e4]);
    const filter = ranges => ipv6 ? ranges : ranges.filter(r => !r.v6);
    if (!bases.length) { setResult([]); return; }
    // (base - exclude - endpoint) ∪ reallowed
    const afterSub = subtract(subtract(filter(bases), filter(excls)), filter(epRanges));
    const merged = mergeRanges([...afterSub, ...filter(reall)]);
    setResult(toCIDRs(merged));
  };

  const copyConf = async () => {
    if (!result?.length) return;
    await navigator.clipboard.writeText(`AllowedIPs = ${result.join(', ')}`);
    setCopiedConf(true); setTimeout(() => setCopiedConf(false), 2000);
  };
  const copyList = async () => {
    if (!result?.length) return;
    await navigator.clipboard.writeText(result.join('\n'));
    setCopiedList(true); setTimeout(() => setCopiedList(false), 2000);
  };
  const applyPreset = p => { setAllowed(p.a); setExcluded(p.x); setReallowed(p.r); setEndpoint(''); setResult(null); setErrs([]); };

  const taBase = {
    width: '100%', background: '#0d1117',
    border: '1px solid #30363d', color: '#c9d1d9',
    padding: '10px 12px', borderRadius: '6px',
    fontSize: '13px', resize: 'vertical',
    boxSizing: 'border-box', fontFamily: mono,
    lineHeight: 1.7, outline: 'none',
  };

  return (
    <div style={{ fontFamily: mono, background: '#010409', minHeight: '100vh', color: '#c9d1d9', padding: '20px 22px', boxSizing: 'border-box' }}>

      {/* Header */}
      <div style={{ marginBottom: '16px' }}>
        <h1 style={{ margin: 0, fontSize: '18px', color: '#58a6ff', fontWeight: 700 }}>
          🔒 WireGuard AllowedIPs 生成器
        </h1>
        <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#8b949e' }}>
          支持三段逻辑：允许范围 → 排除 → 例外放行 &nbsp;·&nbsp; IPv4 + IPv6
        </p>
      </div>

      {/* Presets + IPv6 toggle */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: '12px', color: '#8b949e' }}>预设：</span>
          {PRESETS.map(p => (
            <button key={p.label} onClick={() => applyPreset(p)} style={{
              background: '#161b22', border: '1px solid #30363d', color: '#c9d1d9',
              padding: '5px 11px', borderRadius: '6px', cursor: 'pointer',
              fontSize: '12px', fontFamily: 'system-ui,sans-serif',
            }}
              onMouseEnter={e => e.target.style.borderColor = '#58a6ff'}
              onMouseLeave={e => e.target.style.borderColor = '#30363d'}
            >{p.label}</button>
          ))}
        </div>
        {/* IPv6 Toggle */}
        <div
          onClick={() => setIpv6(v => !v)}
          style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', userSelect: 'none' }}
        >
          <span style={{ fontSize: '12px', color: ipv6 ? '#58a6ff' : '#8b949e', fontFamily: 'system-ui', fontWeight: 600 }}>
            IPv6
          </span>
          <div style={{
            width: '40px', height: '22px', borderRadius: '11px',
            background: ipv6 ? '#1f6feb' : '#21262d',
            border: `1px solid ${ipv6 ? '#388bfd' : '#30363d'}`,
            position: 'relative', transition: 'background 0.2s, border-color 0.2s',
          }}>
            <div style={{
              position: 'absolute', top: '3px',
              left: ipv6 ? '20px' : '3px',
              width: '14px', height: '14px', borderRadius: '50%',
              background: ipv6 ? '#fff' : '#8b949e',
              transition: 'left 0.2s, background 0.2s',
            }} />
          </div>
          <span style={{ fontSize: '11px', color: '#484f58', fontFamily: 'system-ui' }}>
            {ipv6 ? '已启用' : '已禁用'}
          </span>
        </div>
      </div>

      {/* 逻辑说明 */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: '6px',
        marginBottom: '14px', fontSize: '12px', color: '#8b949e',
        background: '#0d1117', border: '1px solid #21262d',
        borderRadius: '6px', padding: '8px 14px',
        fontFamily: 'system-ui,sans-serif',
      }}>
        <span style={{ color: '#a371f7' }}>对端地址（自动排除）</span>
        <span> · </span>
        <span style={{ color: '#3fb950' }}>允许范围</span>
        <span> − </span>
        <span style={{ color: '#f85149' }}>排除 IP</span>
        <span> ∪ </span>
        <span style={{ color: '#e3b341' }}>例外放行</span>
        <span style={{ marginLeft: '6px', color: '#484f58' }}>=&nbsp;最终 AllowedIPs</span>
      </div>

      {/* 三段输入 */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '14px' }}>
        {/* 允许范围 */}
        <div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#3fb950', marginBottom: '6px', fontWeight: 700 }}>
            <span style={{ background: '#1a3a1e', border: '1px solid #3fb950', borderRadius: '4px', padding: '1px 6px' }}>① 允许</span>
            基础路由范围
          </label>
          <textarea value={allowed} onChange={e => setAllowed(e.target.value)}
            placeholder={'0.0.0.0/0\n::/0'}
            style={{ ...taBase, height: '120px', borderColor: '#1e3a22' }} />
        </div>
        {/* 排除 */}
        <div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#f85149', marginBottom: '6px', fontWeight: 700 }}>
            <span style={{ background: '#3a1a1a', border: '1px solid #f85149', borderRadius: '4px', padding: '1px 6px' }}>② 排除</span>
            不走 VPN 的网段
          </label>
          <textarea value={excluded} onChange={e => setExcluded(e.target.value)}
            placeholder={'10.0.0.0/8\n192.168.0.0/16'}
            style={{ ...taBase, height: '120px', borderColor: '#3a1e1e' }} />
        </div>
      </div>

      {/* 对端地址 */}
      <div style={{ marginBottom: '14px' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#a371f7', marginBottom: '6px', fontWeight: 700 }}>
          <span style={{ background: '#1e1230', border: '1px solid #a371f7', borderRadius: '4px', padding: '1px 6px' }}>⓪ 对端地址</span>
          Endpoint IP（自动排除，防止路由死循环）
        </label>
        <input
          value={endpoint}
          onChange={e => setEndpoint(e.target.value)}
          placeholder="1.2.3.4  或  1.2.3.4/32  （VPN 服务器的公网 IP）"
          style={{
            width: '100%', background: '#0d1117', border: '1px solid #1e1230',
            color: '#c9d1d9', padding: '9px 12px', borderRadius: '6px',
            fontSize: '13px', boxSizing: 'border-box', fontFamily: mono, outline: 'none',
          }}
        />
        <div style={{ fontSize: '11px', color: '#484f58', marginTop: '4px', fontFamily: 'system-ui' }}>
          留空则不处理 · 单个 IP 自动补 /32（IPv4）或 /128（IPv6）
        </div>
      </div>

      {/* 例外放行 */}
      <div style={{ marginBottom: '14px' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#e3b341', marginBottom: '6px', fontWeight: 700 }}>
          <span style={{ background: '#2d2a10', border: '1px solid #e3b341', borderRadius: '4px', padding: '1px 6px' }}>③ 例外放行</span>
          在排除范围内，强制走 VPN 的子网（覆盖排除规则）
        </label>
        <textarea value={reallowed} onChange={e => setReallowed(e.target.value)}
          placeholder={'# 例如：排除了 10.0.0.0/8，但希望 10.0.10.0/24 仍然走 VPN\n10.0.10.0/24'}
          style={{ ...taBase, height: '80px', borderColor: '#2d2a10' }} />
        <div style={{ fontSize: '11px', color: '#484f58', marginTop: '4px', fontFamily: 'system-ui' }}>
          留空则不生效 · 每行一条 CIDR，# 开头为注释
        </div>
      </div>

      {/* 生成按钮 */}
      <button onClick={generate} style={{
        width: '100%', background: 'linear-gradient(135deg,#238636,#2ea043)',
        border: 'none', color: '#fff', padding: '11px',
        borderRadius: '8px', cursor: 'pointer', fontSize: '14px',
        fontWeight: 700, fontFamily: 'system-ui,sans-serif',
        marginBottom: '16px', letterSpacing: '0.3px',
        boxShadow: '0 2px 8px rgba(46,160,67,0.3)',
      }}>
        ⚡ 计算 AllowedIPs
      </button>

      {/* 错误提示 */}
      {errs.length > 0 && (
        <div style={{ background: '#1a1116', border: '1px solid #6e1c1c', borderRadius: '6px', padding: '10px 14px', marginBottom: '14px', fontSize: '12px' }}>
          <div style={{ color: '#f85149', fontWeight: 700, marginBottom: '4px' }}>⚠️ 以下条目格式无效，已跳过</div>
          {errs.map((e, i) => <div key={i} style={{ color: '#ff7b72', marginTop: '2px' }}>{e}</div>)}
        </div>
      )}

      {/* 结果 */}
      {result !== null && (
        <div style={{ background: '#0d1117', border: '1px solid #30363d', borderRadius: '8px', overflow: 'hidden' }}>
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '10px 14px', borderBottom: '1px solid #21262d', background: '#161b22',
          }}>
            <span style={{ fontSize: '12px', color: '#8b949e', fontFamily: 'system-ui' }}>
              生成结果 &nbsp;·&nbsp;
              <span style={{ color: result.length > 0 ? '#58a6ff' : '#f85149', fontWeight: 700 }}>
                {result.length} 条 CIDR
              </span>
            </span>
            {result.length > 0 && (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button onClick={copyList} style={{ background: '#21262d', border: '1px solid #30363d', color: '#c9d1d9', padding: '4px 10px', borderRadius: '5px', cursor: 'pointer', fontSize: '12px', fontFamily: 'system-ui' }}>
                  {copiedList ? '✓ 已复制' : '复制列表'}
                </button>
                <button onClick={copyConf} style={{ background: copiedConf ? '#1a7f37' : '#238636', border: 'none', color: '#fff', padding: '4px 14px', borderRadius: '5px', cursor: 'pointer', fontSize: '12px', fontWeight: 700, fontFamily: 'system-ui' }}>
                  {copiedConf ? '✓ 已复制' : '📋 复制 AllowedIPs ='}
                </button>
              </div>
            )}
          </div>

          {result.length === 0 ? (
            <div style={{ padding: '28px', textAlign: 'center', color: '#8b949e', fontSize: '13px', fontFamily: 'system-ui' }}>
              ⚠️ 结果为空（排除范围覆盖了所有基础范围，且无例外放行）
            </div>
          ) : (
            <>
              <div style={{ padding: '12px 14px', borderBottom: '1px solid #21262d', background: '#010409' }}>
                <div style={{ fontSize: '11px', color: '#484f58', marginBottom: '5px' }}>wg0.conf 粘贴格式</div>
                <div style={{ fontSize: '12px', color: '#79c0ff', lineHeight: 1.6, maxHeight: '80px', overflowY: 'auto', wordBreak: 'break-all' }}>
                  <span style={{ color: '#8b949e' }}>AllowedIPs = </span>{result.join(', ')}
                </div>
              </div>
              <div style={{ padding: '12px 14px' }}>
                <div style={{ fontSize: '11px', color: '#484f58', marginBottom: '6px' }}>逐条列表</div>
                <div style={{ maxHeight: '200px', overflowY: 'auto', fontSize: '13px', color: '#a5f3fc', lineHeight: 1.9 }}>
                  {result.map((c, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ color: '#484f58', fontSize: '11px', minWidth: '28px', textAlign: 'right' }}>{i + 1}</span>
                      <span>{c}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
