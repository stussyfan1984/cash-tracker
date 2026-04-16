import { useState, useEffect, useCallback } from "react";

const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzCCy0lEeqWyAEIw2tZcJDLYjAWNxCjnhYQxKX15GxYcfdvGwCxL6IdphsZJ8lRDxcH/exec";

const ACCOUNTS = {
  company: {
    label: "公司現金",
    key: "cash_records_company",
    accent: "#3dff7e",
    categories: ["餐飲備料", "店務雜支", "員工薪資", "行銷活動", "借貸", "其他"],
  },
  personal: {
    label: "個人記帳",
    key: "cash_records_personal",
    accent: "#f5c542",
    categories: ["食衣住行", "餐飲", "娛樂", "借貸", "其他"],
  },
};

const formatAmount = (n) =>
  new Intl.NumberFormat("zh-TW", { style: "currency", currency: "TWD", minimumFractionDigits: 0 }).format(n);

const formatTime = (iso) => {
  const d = new Date(iso);
  return `${(d.getMonth() + 1).toString().padStart(2, "0")}/${d.getDate().toString().padStart(2, "0")} ${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
};

const syncToSheet = async (record, account) => {
  try {
    const formData = new URLSearchParams();
    formData.append("data", JSON.stringify({ ...record, account }));
    await fetch(SCRIPT_URL, {
      method: "POST",
      mode: "no-cors",
      body: formData,
    });
    return true;
  } catch (_) {
    return false;
  }
};

const loadFromSheet = async () => {
  try {
    const res = await fetch(SCRIPT_URL);
    const data = await res.json();
    if (data.company || data.personal) return data;
    return null;
  } catch (_) {
    return null;
  }
};

export default function App() {
  const [account, setAccount] = useState("company");
  const [allRecords, setAllRecords] = useState({ company: [], personal: [] });
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [category, setCategory] = useState(ACCOUNTS.company.categories[0]);
  const [showHistory, setShowHistory] = useState(false);
  const [syncStatus, setSyncStatus] = useState("");
  const [filterCat, setFilterCat] = useState("全部");
  const [datePreset, setDatePreset] = useState("全部");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [showCustomDate, setShowCustomDate] = useState(false);

  const cfg = ACCOUNTS[account];
  const records = allRecords[account];

  // Load: try Sheets first, fallback to localStorage
  useEffect(() => {
    (async () => {
      const sheetData = await loadFromSheet();
      if (sheetData) {
        setAllRecords({
          company: sheetData.company || [],
          personal: sheetData.personal || [],
        });
        localStorage.setItem("cash_records_company", JSON.stringify(sheetData.company || []));
        localStorage.setItem("cash_records_personal", JSON.stringify(sheetData.personal || []));
      } else {
        const result = { company: [], personal: [] };
        for (const key of ["company", "personal"]) {
          try {
            const raw = localStorage.getItem(ACCOUNTS[key].key);
            if (raw) result[key] = JSON.parse(raw);
          } catch (_) {}
        }
        setAllRecords(result);
      }
      setLoaded(true);
    })();
  }, []);

  const saveLocal = useCallback((acct, recs) => {
    try { localStorage.setItem(ACCOUNTS[acct].key, JSON.stringify(recs)); } catch (_) {}
  }, []);

  const switchAccount = (acct) => {
    setAccount(acct);
    setMode(null); setAmount(""); setNote("");
    setCategory(ACCOUNTS[acct].categories[0]);
    setFilterCat("全部"); setDatePreset("全部");
    setShowCustomDate(false); setShowHistory(false);
  };

  const balance = records.reduce((acc, r) => acc + r.delta, 0);

  const submit = () => {
    const val = parseInt(amount.replace(/[^0-9]/g, ""), 10);
    if (!val || isNaN(val)) return;
    const delta = mode === "in" ? val : -val;
    const newRec = {
      id: Date.now(),
      delta,
      note: note.trim() || (mode === "in" ? "收入" : "支出"),
      category,
      time: new Date().toISOString(),
    };
    const updated = [newRec, ...records];
    setAllRecords(prev => ({ ...prev, [account]: updated }));
    saveLocal(account, updated);
    setAmount(""); setNote(""); setMode(null);
    setSyncStatus("syncing");
    syncToSheet(newRec, account).then(ok => {
      setSyncStatus(ok ? "ok" : "fail");
      setTimeout(() => setSyncStatus(""), 3000);
    });
  };

  const deleteRecord = (id) => {
    const updated = records.filter(r => r.id !== id);
    setAllRecords(prev => ({ ...prev, [account]: updated }));
    saveLocal(account, updated);
  };

  const exportCSV = () => {
    const rows = [["日期", "時間", "帳號", "分類", "備註", "金額", "方向"]];
    for (const [acct, recs] of Object.entries(allRecords)) {
      for (const r of recs) {
        const d = new Date(r.time);
        rows.push([
          `${d.getFullYear()}/${String(d.getMonth()+1).padStart(2,"0")}/${String(d.getDate()).padStart(2,"0")}`,
          `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`,
          ACCOUNTS[acct].label,
          r.category, r.note,
          Math.abs(r.delta),
          r.delta > 0 ? "收入" : "支出",
        ]);
      }
    }
    const csv = "\uFEFF" + rows.map(r => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `cash-tracker-${new Date().toISOString().slice(0,10)}.csv`;
    a.click(); URL.revokeObjectURL(url);
  };

  const toDateStr = (iso) => new Date(iso).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const weekStart = (() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0,10); })();
  const monthStart = today.slice(0, 7) + "-01";

  const dateFilter = (r) => {
    const d = toDateStr(r.time);
    if (datePreset === "今天") return d === today;
    if (datePreset === "昨天") return d === yesterday;
    if (datePreset === "本週") return d >= weekStart && d <= today;
    if (datePreset === "本月") return d >= monthStart && d <= today;
    if (datePreset === "自訂") {
      if (customFrom && d < customFrom) return false;
      if (customTo && d > customTo) return false;
      return true;
    }
    return true;
  };

  const filtered = records.filter(r => filterCat === "全部" || r.category === filterCat).filter(dateFilter);
  const filteredIn = filtered.filter(r => r.delta > 0).reduce((a, r) => a + r.delta, 0);
  const filteredOut = filtered.filter(r => r.delta < 0).reduce((a, r) => a + r.delta, 0);
  const todayIn = records.filter(r => r.delta > 0 && toDateStr(r.time) === today).reduce((a, r) => a + r.delta, 0);
  const todayOut = records.filter(r => r.delta < 0 && toDateStr(r.time) === today).reduce((a, r) => a + r.delta, 0);

  const numpad = ["1","2","3","4","5","6","7","8","9","000","0","⌫"];
  const handleNumpad = (v) => {
    if (v === "⌫") { setAmount(p => p.slice(0, -1)); return; }
    setAmount(p => (p + v).replace(/^0+([1-9])/, "$1").slice(0, 7));
  };

  if (!loaded) return (
    <div style={{ background:"#0a0a0a", height:"100vh", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", color:"#3dff7e", fontFamily:"monospace", gap:8 }}>
      <div style={{fontSize:13}}>⟳ 從 Google Sheets 載入...</div>
      <div style={{fontSize:10, color:"#444"}}>首次讀取可能需要幾秒</div>
    </div>
  );

  return (
    <div style={{ background:"#0a0a0a", minHeight:"100vh", color:"#f0f0f0", fontFamily:"'Courier New', monospace", maxWidth:420, margin:"0 auto", padding:"0 0 80px", overflowX:"hidden" }}>
      <style>{`
        * { box-sizing: border-box; }
        @keyframes fadeUp { from { opacity:0; transform:translateY(10px); } to { opacity:1; transform:translateY(0); } }
        .rec-row { animation: fadeUp .25s ease both; }
        .btn-press:active { transform: scale(.94); filter: brightness(1.15); }
        input[type="date"]::-webkit-calendar-picker-indicator { filter: invert(0.6); }
      `}</style>

      {/* Account Switcher */}
      <div style={{ display:"flex", borderBottom:"2px solid #1a1a1a" }}>
        {Object.entries(ACCOUNTS).map(([key, a]) => (
          <button key={key} className="btn-press" onClick={() => switchAccount(key)} style={{
            flex:1, padding:"15px 0", background:"transparent", border:"none", cursor:"pointer",
            fontFamily:"inherit", fontSize:13, fontWeight:700, letterSpacing:1,
            color: account===key ? a.accent : "#3a3a3a",
            borderBottom: `2.5px solid ${account===key ? a.accent : "transparent"}`,
            marginBottom:-2, transition:"all .2s",
          }}>{a.label}</button>
        ))}
      </div>

      {/* Header */}
      <div style={{ padding:"16px 20px 0", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
        <div>
          <div style={{ fontSize:10, color:"#555", letterSpacing:3, textTransform:"uppercase" }}>Cash Register</div>
          <div style={{ fontSize:12, color:cfg.accent, letterSpacing:1, display:"flex", alignItems:"center", gap:6, flexWrap:"wrap" }}>
            {account==="company" ? "Razzle Dazzle" : "Blake · Personal"}
            {syncStatus && (
              <span style={{ fontSize:10, color: syncStatus==="syncing"?"#888": syncStatus==="ok"?"#3dff7e":"#ff4444" }}>
                {syncStatus==="syncing" ? "⟳ 同步中" : syncStatus==="ok" ? "☁ 已同步" : "⚠ 同步失敗"}
              </span>
            )}
          </div>
        </div>
        <div style={{ display:"flex", gap:8 }}>
          <button className="btn-press" onClick={exportCSV} style={{
            background:"transparent", border:"1.5px solid #333", color:"#555",
            padding:"6px 10px", borderRadius:4, cursor:"pointer", fontSize:11, fontFamily:"inherit", fontWeight:700,
          }}>CSV</button>
          <button className="btn-press" onClick={() => setShowHistory(!showHistory)} style={{
            background: showHistory ? cfg.accent : "transparent",
            border:`1.5px solid ${cfg.accent}`, color: showHistory ? "#0a0a0a" : cfg.accent,
            padding:"6px 14px", borderRadius:4, cursor:"pointer", fontSize:12, fontFamily:"inherit", fontWeight:700, transition:"all .15s",
          }}>{showHistory ? "記帳" : "明細"}</button>
        </div>
      </div>

      {/* Balance */}
      <div style={{ padding:"14px 20px 0" }}>
        <div style={{ fontSize:11, color:"#555", letterSpacing:2, marginBottom:4 }}>CURRENT BALANCE</div>
        <div style={{ fontSize:44, fontWeight:700, letterSpacing:-1, color:balance>=0?"#f0f0f0":"#ff5555", lineHeight:1 }}>
          {formatAmount(balance)}
        </div>
        <div style={{ display:"flex", gap:16, marginTop:10 }}>
          <div style={{fontSize:11}}><span style={{color:"#555"}}>今日入 </span><span style={{color:cfg.accent}}>+{formatAmount(todayIn)}</span></div>
          <div style={{fontSize:11}}><span style={{color:"#555"}}>今日出 </span><span style={{color:"#ff6b6b"}}>{formatAmount(todayOut)}</span></div>
        </div>
      </div>

      <div style={{ height:1, background:"#1e1e1e", margin:"14px 0" }} />

      {!showHistory ? (
        <div style={{ padding:"0 20px" }}>
          {!mode && (
            <div style={{ display:"flex", gap:12, animation:"fadeUp .2s ease" }}>
              <button className="btn-press" onClick={() => setMode("in")} style={{ flex:1, padding:"18px 0", border:`2px solid ${cfg.accent}`, background:"transparent", color:cfg.accent, fontSize:20, fontWeight:700, borderRadius:8, cursor:"pointer", fontFamily:"inherit", letterSpacing:2, transition:"all .15s" }}>+ 收入</button>
              <button className="btn-press" onClick={() => setMode("out")} style={{ flex:1, padding:"18px 0", border:"2px solid #ff6b6b", background:"transparent", color:"#ff6b6b", fontSize:20, fontWeight:700, borderRadius:8, cursor:"pointer", fontFamily:"inherit", letterSpacing:2, transition:"all .15s" }}>− 支出</button>
            </div>
          )}
          {mode && (
            <div style={{ animation:"fadeUp .2s ease" }}>
              <div style={{ background:"#111", border:`2px solid ${mode==="in"?cfg.accent:"#ff6b6b"}`, borderRadius:8, padding:"14px 18px", marginBottom:10 }}>
                <div style={{ fontSize:11, color:"#555", marginBottom:6, letterSpacing:2 }}>{mode==="in"?"▲ 收入金額":"▼ 支出金額"}</div>
                <div style={{ fontSize:38, fontWeight:700, color:mode==="in"?cfg.accent:"#ff6b6b", minHeight:48, letterSpacing:1 }}>
                  {amount ? `$${parseInt(amount||0).toLocaleString()}` : <span style={{color:"#333"}}>$0</span>}
                </div>
              </div>
              <input value={note} onChange={e=>setNote(e.target.value)} placeholder="備註（可略）"
                style={{ width:"100%", background:"#111", border:"1.5px solid #2a2a2a", color:"#f0f0f0", padding:"10px 14px", borderRadius:6, fontSize:14, fontFamily:"inherit", outline:"none", marginBottom:10 }} />
              <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginBottom:14 }}>
                {cfg.categories.map(c => (
                  <button key={c} className="btn-press" onClick={() => setCategory(c)} style={{ padding:"5px 10px", borderRadius:20, fontSize:11, fontFamily:"inherit", cursor:"pointer", transition:"all .12s", background:category===c?cfg.accent:"transparent", border:`1.5px solid ${category===c?cfg.accent:"#333"}`, color:category===c?"#0a0a0a":"#666", fontWeight:category===c?700:400 }}>{c}</button>
                ))}
              </div>
              <div style={{ display:"grid", gridTemplateColumns:"repeat(3, 1fr)", gap:8, marginBottom:12 }}>
                {numpad.map(k => (
                  <button key={k} className="btn-press" onClick={() => handleNumpad(k)} style={{ background:k==="⌫"?"#1e1e1e":"#161616", border:"1.5px solid #222", borderRadius:8, color:k==="⌫"?"#ff6b6b":"#f0f0f0", fontSize:k==="000"?15:20, fontWeight:600, padding:"16px 0", cursor:"pointer", fontFamily:"inherit", transition:"all .1s" }}>{k}</button>
                ))}
              </div>
              <div style={{ display:"flex", gap:10 }}>
                <button className="btn-press" onClick={() => { setMode(null); setAmount(""); setNote(""); }} style={{ flex:1, padding:"14px 0", background:"transparent", border:"1.5px solid #333", color:"#666", borderRadius:8, cursor:"pointer", fontSize:15, fontFamily:"inherit" }}>取消</button>
                <button className="btn-press" onClick={submit} disabled={!amount} style={{ flex:2, padding:"14px 0", background:amount?(mode==="in"?cfg.accent:"#ff6b6b"):"#1a1a1a", border:"none", borderRadius:8, cursor:amount?"pointer":"default", color:amount?"#0a0a0a":"#333", fontSize:16, fontWeight:700, fontFamily:"inherit", transition:"all .15s" }}>確認{mode==="in"?"收入":"支出"}</button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div style={{ padding:"0 20px" }}>
          <div style={{ marginBottom:10 }}>
            <div style={{ fontSize:10, color:"#555", letterSpacing:2, marginBottom:6 }}>DATE RANGE</div>
            <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
              {["全部","今天","昨天","本週","本月","自訂"].map(p => (
                <button key={p} className="btn-press" onClick={() => { setDatePreset(p); setShowCustomDate(p==="自訂"); }} style={{ padding:"5px 11px", borderRadius:20, fontSize:11, fontFamily:"inherit", cursor:"pointer", transition:"all .12s", background:datePreset===p?"#f0f0f0":"transparent", border:`1.5px solid ${datePreset===p?"#f0f0f0":"#333"}`, color:datePreset===p?"#0a0a0a":"#666", fontWeight:datePreset===p?700:400 }}>{p}</button>
              ))}
            </div>
          </div>
          {showCustomDate && (
            <div style={{ display:"flex", gap:8, marginBottom:10, animation:"fadeUp .15s ease" }}>
              <div style={{flex:1}}>
                <div style={{fontSize:10, color:"#555", marginBottom:3}}>從</div>
                <input type="date" value={customFrom} onChange={e=>setCustomFrom(e.target.value)} style={{ width:"100%", background:"#111", border:"1.5px solid #2a2a2a", color:"#f0f0f0", padding:"8px 10px", borderRadius:6, fontSize:13, fontFamily:"inherit", outline:"none", colorScheme:"dark" }} />
              </div>
              <div style={{flex:1}}>
                <div style={{fontSize:10, color:"#555", marginBottom:3}}>到</div>
                <input type="date" value={customTo} onChange={e=>setCustomTo(e.target.value)} style={{ width:"100%", background:"#111", border:"1.5px solid #2a2a2a", color:"#f0f0f0", padding:"8px 10px", borderRadius:6, fontSize:13, fontFamily:"inherit", outline:"none", colorScheme:"dark" }} />
              </div>
            </div>
          )}
          <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginBottom:10 }}>
            {["全部", ...cfg.categories].map(c => (
              <button key={c} className="btn-press" onClick={() => setFilterCat(c)} style={{ padding:"4px 10px", borderRadius:20, fontSize:11, fontFamily:"inherit", cursor:"pointer", transition:"all .12s", background:filterCat===c?cfg.accent:"transparent", border:`1.5px solid ${filterCat===c?cfg.accent:"#333"}`, color:filterCat===c?"#0a0a0a":"#666", fontWeight:filterCat===c?700:400 }}>{c}</button>
            ))}
          </div>
          {filtered.length > 0 && (
            <div style={{ background:"#111", borderRadius:8, padding:"10px 14px", display:"flex", justifyContent:"space-between", marginBottom:12, border:"1px solid #1e1e1e" }}>
              <div style={{fontSize:11}}><span style={{color:"#555"}}>收入 </span><span style={{color:cfg.accent, fontWeight:700}}>+{formatAmount(filteredIn)}</span></div>
              <div style={{fontSize:11}}><span style={{color:"#555"}}>支出 </span><span style={{color:"#ff6b6b", fontWeight:700}}>{formatAmount(filteredOut)}</span></div>
              <div style={{fontSize:11}}><span style={{color:"#555"}}>淨額 </span><span style={{color:filteredIn+filteredOut>=0?"#f0f0f0":"#ff6b6b", fontWeight:700}}>{formatAmount(filteredIn+filteredOut)}</span></div>
            </div>
          )}
          {filtered.length === 0 && <div style={{ textAlign:"center", color:"#333", padding:"40px 0", fontSize:13 }}>此區間無記錄</div>}
          <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
            {filtered.map((r, i) => (
              <div key={r.id} className="rec-row" style={{ animationDelay:`${i*0.04}s`, background:"#111", borderRadius:8, padding:"12px 14px", borderLeft:`3px solid ${r.delta>0?cfg.accent:"#ff6b6b"}`, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                <div style={{flex:1, minWidth:0}}>
                  <div style={{fontSize:14, fontWeight:600, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis"}}>{r.note}</div>
                  <div style={{fontSize:10, color:"#444", marginTop:3}}>{r.category} · {formatTime(r.time)}</div>
                </div>
                <div style={{display:"flex", alignItems:"center", gap:10, marginLeft:12}}>
                  <div style={{fontSize:17, fontWeight:700, color:r.delta>0?cfg.accent:"#ff6b6b", whiteSpace:"nowrap"}}>{r.delta>0?"+":""}{formatAmount(r.delta)}</div>
                  <button className="btn-press" onClick={() => deleteRecord(r.id)} style={{background:"none", border:"none", color:"#333", cursor:"pointer", fontSize:16, padding:0, lineHeight:1}}>✕</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
