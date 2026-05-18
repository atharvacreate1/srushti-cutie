/**
 * nlp_engine.js — Srushti Cutie 💖 Production NLP Engine v2
 * Fully offline. Zero server calls.
 *
 * CRITICAL FIX v2: Quantity-boundary splitting.
 * "1 roti 1 cup basundi 1 bowl rice 100 gm paneer" now correctly
 * splits into 4 items by detecting number-food boundaries.
 */
(function(G){
"use strict";

/* ════════ TYPO CORRECTION (longest-first replacement) ════════ */
const TYPOS = {
  "biryni":"biryani","biriyani":"biryani","biriani":"biryani","biriany":"biryani","briayni":"biryani","birany":"biryani","biryany":"biryani",
  "chapathi":"chapati","chappati":"chapati","chappathi":"chapati","rotti":"roti","rotii":"roti",
  "daal":"dal","dhal":"dal","dhaal":"dal",
  "vadapav":"vada pav","wada pav":"vada pav","wadapav":"vada pav","wada pao":"vada pav",
  "pani poori":"pani puri","pani pori":"pani puri","golgappa":"pani puri","gol gappa":"pani puri",
  "bhajia":"bhajiya","bajiya":"bhajiya","pakoda":"pakora",
  "samose":"samosa","samoosa":"samosa",
  "protien":"protein","protine":"protein","whay":"whey",
  "cutting chai":"chai","cutting tea":"chai","chai tea":"chai",
  "nariyal pani":"coconut water","nariyal water":"coconut water",
  "mc aloo tikky":"mcaloo tikki","mc aloo tiki":"mcaloo tikki","mc tikki":"mcaloo tikki",
  "aloo tikki burger":"mcaloo tikki",
  "domino's":"dominos","dominoes":"dominos",
  "panneer":"paneer","paner":"paneer","panir":"paneer",
  "chole bhature":"chole bhatura","cholay":"chole",
  "rajmah":"rajma","rajmaa":"rajma",
  "gulab jamoon":"gulab jamun","gulab jaman":"gulab jamun","gulam jamun":"gulab jamun",
  "rasgula":"rasgulla",
  "maggi noodles":"maggi","2 minute noodles":"maggi",
  "pohe":"poha","pohaa":"poha",
  "uppma":"upma","uppuma":"upma",
  "khicdi":"khichdi","khichadi":"khichdi","khichri":"khichdi",
  "idly":"idli","iddli":"idli","idlee":"idli",
  "uttappa":"uttapam","utthapam":"uttapam","oothappam":"uttapam",
  "sambhar":"sambar","sambhaar":"sambar",
  "basoondi":"basundi","basundy":"basundi",
  "post workout":"post-workout","postworkout":"post-workout",
  "lassi sweet":"sweet lassi",
};
const TYPO_KEYS = Object.keys(TYPOS).sort((a,b)=>b.length-a.length);

/* ════════ NUMBER WORDS (Hindi + English) ════════ */
const NUMS = {
  "a":1,"an":1,"one":1,"two":2,"three":3,"four":4,"five":5,"six":6,"seven":7,"eight":8,"nine":9,"ten":10,
  "half":0.5,"quarter":0.25,"couple":2,"few":3,"some":1,
  "ek":1,"do":2,"teen":3,"tin":3,"char":4,"paanch":5,"panch":5,
  "cheh":6,"saath":7,"aath":8,"nau":9,"das":10,
  "adha":0.5,"aadha":0.5,"aadhi":0.5,"dedh":1.5,"dhed":1.5,
  "thoda":0.5,"thodi":0.5,"kuch":1,
};

/* ════════ STOP WORDS ════════ */
const STOPS = new Set([
  "i","ive","had","have","ate","eaten","eat","eating","drank","drink","consumed","took","taken","grabbed","finished",
  "for","with","then","also","plus","along","after","before","during","at","in","on","my","the","some","just","only",
  "today","yesterday","this","that","morning","afternoon","evening","night","time",
  "breakfast","lunch","dinner","snack","meal","food","khana","nashta","naashta",
  "mujhe","mene","maine","mere","khaya","khaaya","piya","peya","liya","wala","wali","aur",
]);

/* ════════ SERVING / VESSEL WORDS ════════ */
const VESSELS = {
  "katori":1,"katora":1,"bowl":1,"cup":1,"glass":1,"mug":1.2,
  "plate":1.5,"full plate":2,"half plate":0.75,"thali":2,
  "serving":1,"portion":1,"scoop":1,
  "spoon":0.3,"tsp":0.2,"tbsp":0.4,"tablespoon":0.4,"teaspoon":0.2,
  "slice":1,"piece":1,"pc":1,"pieces":1,"pcs":1,
  "handful":1,"fistful":1,"packet":1,"pack":1,"bar":1,"can":1,"bottle":2,
  "vati":1,"vaati":1,"piyala":1,
};
const VESSEL_SET = new Set(Object.keys(VESSELS));
const UNIT_WORDS = new Set(["gm","gms","gram","grams","g","kg","ml","oz","ltr","litre","liter"]);

/* ════════ SEPARATOR PATTERN ════════ */
const SEP = /[,;|]+|\band\b|\bplus\b|\balso\b|\bthen\b|\baur\b|\bor\b/gi;

/* ════════ NORMALIZE ════════ */
function norm(t){
  return t.toLowerCase().replace(/['"''""]/g,"").replace(/[^a-z0-9\s.\-]/g," ").replace(/\s+/g," ").trim();
}
function fixTypos(t){
  for(const k of TYPO_KEYS) if(t.includes(k)){
    t=t.replace(new RegExp("\\b"+esc(k)+"\\b","g"),TYPOS[k]);
  }
  return t;
}
function esc(s){return s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}

/* ════════ INDEX ════════ */
let IDX=null, FUSE=null, KEYMAP={};

function buildIndex(db, custom, overrides){
  IDX=[]; KEYMAP={}; FUSE=null;
  function add(f,cat){
    if(overrides&&overrides[f.id]) f={...f,...overrides[f.id]};
    const keys=new Set();
    const nl=f.name.toLowerCase(); keys.add(nl);
    nl.split(/[\s/()]+/).forEach(t=>t.length>2&&keys.add(t));
    if(f.aliases) f.aliases.forEach(a=>{const al=a.toLowerCase().trim();keys.add(al);al.split(/\s+/).forEach(t=>t.length>2&&keys.add(t));});
    if(f.searchableTokens) f.searchableTokens.forEach(t=>keys.add(t.toLowerCase()));
    if(f.brands) f.brands.forEach(b=>keys.add(b.toLowerCase()));
    if(f.confidenceHints) f.confidenceHints.forEach(h=>keys.add(h.toLowerCase()));
    const ka=Array.from(keys);
    const entry={food:f,keys:ka,cat:cat||f.category||""};
    IDX.push(entry);
    ka.forEach(k=>{if(!KEYMAP[k])KEYMAP[k]=[];KEYMAP[k].push(entry);});
  }
  if(Array.isArray(db)) db.forEach(f=>add(f,f.category));
  else for(const[c,items]of Object.entries(db)) items.forEach(f=>add(f,c));
  if(custom) custom.forEach(f=>add(f,"My Foods"));

  if(typeof Fuse!=="undefined"&&IDX.length){
    FUSE=new Fuse(IDX.map((e,i)=>({_i:i,n:e.food.name,k:e.keys.join(" ")})),
      {keys:[{name:"n",weight:.6},{name:"k",weight:.4}],threshold:.4,distance:200,minMatchCharLength:2,includeScore:true,ignoreLocation:true});
  }
  return IDX.length;
}

/* ════════ MATCH PHRASE → FOOD ════════ */
function match(phrase){
  if(!phrase||phrase.length<2||!IDX) return null;
  const ph=phrase.toLowerCase().trim();
  let best=null;
  // Pass 1: exact key
  if(KEYMAP[ph]){const e=KEYMAP[ph][0];return{food:e.food,score:1,type:"exact",cat:e.cat};}
  // Pass 2: prefix / reverse prefix
  for(const e of IDX) for(const k of e.keys){
    if(k.length<3)continue;
    if(ph===k){const s=1;if(!best||s>best.score)best={food:e.food,score:s,type:"exact",cat:e.cat};}
    else if(ph.startsWith(k+" ")||k.startsWith(ph+" ")){
      const s=.82+(Math.min(k.length,ph.length)/Math.max(k.length,ph.length))*.12;
      if(!best||s>best.score)best={food:e.food,score:s,type:"prefix",cat:e.cat};
    }
  }
  if(best&&best.score>=.82)return best;
  // Pass 3: Fuse.js fuzzy
  if(FUSE){
    const r=FUSE.search(ph,{limit:3});
    if(r.length&&r[0].score<.42){
      const e=IDX[r[0].item._i];
      const s=.5+(1-r[0].score)*.45;
      if(!best||s>best.score)best={food:e.food,score:s,type:"fuzzy",cat:e.cat};
    }
  }
  // Pass 4: word boundary
  for(const e of IDX) for(const k of e.keys){
    if(k.length<3)continue;
    try{if(new RegExp("\\b"+esc(k)+"\\b","i").test(ph)){
      const s=.55+(k.length/Math.max(ph.length,1))*.3;
      if(!best||s>best.score)best={food:e.food,score:s,type:"word",cat:e.cat};
    }}catch(_){}
  }
  if(best&&best.score>=.55)return best;
  // Pass 5: substring
  for(const e of IDX) for(const k of e.keys){
    if(k.length<4)continue;
    if(ph.includes(k)||k.includes(ph)){
      const s=.35+(Math.min(k.length,ph.length)/Math.max(k.length,ph.length))*.2;
      if(!best||s>best.score)best={food:e.food,score:s,type:"sub",cat:e.cat};
    }
  }
  return best&&best.score>=.30?best:null;
}

/* ════════ PROGRESSIVE MATCH (try longest phrase → shortest) ════════ */
function matchProg(tokens){
  if(!tokens.length)return null;
  for(let len=tokens.length;len>=1;len--){
    const ph=tokens.slice(0,len).join(" ");
    if(ph.length<2)continue;
    const r=match(ph);
    if(r&&r.score>=.55)return{...r,ate:len};
  }
  // try skipping first token
  if(tokens.length>1) for(let len=tokens.length-1;len>=1;len--){
    const ph=tokens.slice(1,1+len).join(" ");
    if(ph.length<2)continue;
    const r=match(ph);
    if(r&&r.score>=.60)return{...r,ate:1+len};
  }
  const fb=match(tokens.join(" "));
  if(fb&&fb.score>=.45)return{...fb,ate:tokens.length};
  return null;
}

/* ══════════════════════════════════════════════════════
   CRITICAL FIX: QUANTITY-BOUNDARY SPLITTER
   Splits "1 roti 1 cup basundi 1 bowl rice 100 gm paneer"
   into ["1 roti", "1 cup basundi", "1 bowl rice", "100 gm paneer"]
   by detecting where a new number starts a new food item.
══════════════════════════════════════════════════════ */
function splitByQuantityBoundary(text){
  // First split by explicit separators (and, comma, etc.)
  const rawSegs = text.split(SEP).map(s=>s.trim()).filter(s=>s);
  const result = [];
  for(const seg of rawSegs){
    // Within each segment, find quantity boundaries
    // Pattern: look for positions where a number/number-word appears
    // and is NOT at the very start (which is normal)
    const tokens = seg.split(/\s+/);
    if(tokens.length<=3){ result.push(seg); continue; }

    let current = [];
    for(let i=0; i<tokens.length; i++){
      const t = tokens[i];
      const isNum = /^\d+(\.\d+)?$/.test(t) || NUMS[t]!==undefined;

      // If this is a number AND we already have some food tokens accumulated,
      // this is a boundary — push current segment and start new one
      if(isNum && current.length>0){
        // Check the token isn't a unit continuation like "100 gm" after food
        // Peek: if the PREVIOUS token is a number, this might be "100 gm" → not a boundary
        const prevIsNum = current.length>0 && (/^\d+(\.\d+)?$/.test(current[current.length-1]) || UNIT_WORDS.has(current[current.length-1]));
        if(!prevIsNum){
          result.push(current.join(" "));
          current = [t];
          continue;
        }
      }
      current.push(t);
    }
    if(current.length) result.push(current.join(" "));
  }
  return result;
}

/* ════════ EXTRACT QTY + VESSEL from token array ════════ */
function extractQV(tokens){
  let qty=1, vessel=null, mult=1, ate=0;

  // Find quantity in first 3 tokens
  for(let i=0;i<Math.min(3,tokens.length);i++){
    const t=tokens[i];
    if(/^\d+(\.\d+)?$/.test(t)){
      qty=parseFloat(t);ate=i+1;
      // check "2 and half"
      if(i+2<tokens.length&&tokens[i+1]==="and"&&(tokens[i+2]==="half"||tokens[i+2]==="a")){qty+=.5;ate=i+3;}
      break;
    }
    if(NUMS[t]!==undefined){qty=NUMS[t];ate=i+1;break;}
  }

  // Find vessel in next 3 tokens
  for(let i=ate;i<Math.min(ate+3,tokens.length);i++){
    const t=tokens[i];
    // two-word vessel
    if(i+1<tokens.length){const tw=t+" "+tokens[i+1];if(VESSELS[tw]!==undefined){vessel=tw;mult=VESSELS[tw];ate=i+2;break;}}
    // unit word (gm, gram, etc.) — skip it
    if(UNIT_WORDS.has(t)){ate=i+1;continue;}
    if(VESSELS[t]!==undefined){vessel=t;mult=VESSELS[t];ate=i+1;break;}
  }

  return {qty,vessel,mult,ate};
}

/* ════════ CLEAN TOKENS ════════ */
function clean(tokens){
  // Strip leading stops
  while(tokens.length&&STOPS.has(tokens[0]))tokens.shift();
  // Strip trailing vessels/units/stops
  while(tokens.length&&(VESSEL_SET.has(tokens[tokens.length-1])||UNIT_WORDS.has(tokens[tokens.length-1])||STOPS.has(tokens[tokens.length-1])))tokens.pop();
  // Strip "of"/"the"/"a" anywhere
  tokens=tokens.filter(t=>t!=="of"&&t!=="the"&&t!=="a"&&t!=="an"&&t!=="fresh"&&t!=="cooked"&&t!=="boiled");
  return tokens;
}

/* ════════ MAIN PARSE ════════ */
function parse(raw, db, custom, overrides){
  if(!raw||!raw.trim())return[];
  if(!IDX)buildIndex(db,custom,overrides);

  let text = norm(raw);
  text = fixTypos(text);

  const segments = splitByQuantityBoundary(text);
  const results = [];

  for(const seg of segments){
    if(!seg)continue;
    let tokens = seg.split(/\s+/).filter(t=>t);
    const {qty,vessel,mult,ate} = extractQV(tokens);
    tokens = tokens.slice(ate);
    tokens = clean([...tokens]);
    const phrase = tokens.join(" ").trim();
    if(!phrase||phrase.length<2)continue;

    const m = matchProg(tokens);
    if(m){
      const f=m.food;
      const scaledKcal=Math.round((f.kcal||0)*qty*mult);
      const scaledP=+((f.p||0)*qty*mult).toFixed(1);
      const scaledC=+((f.c||0)*qty*mult).toFixed(1);
      const scaledF=+((f.f||0)*qty*mult).toFixed(1);
      results.push({
        food:f, quantity:qty, vessel, servingMultiplier:mult,
        scaled:{kcal:scaledKcal,p:scaledP,c:scaledC,f:scaledF},
        matchedText:seg, matchType:m.type, score:m.score, recognized:true
      });
    }else{
      results.push({
        food:null, quantity:qty, vessel, servingMultiplier:mult,
        scaled:null, matchedText:seg, matchType:null, score:0, recognized:false
      });
    }
  }
  return results;
}

/* ════════ REBUILD ════════ */
function rebuildIndex(db,custom,overrides){
  IDX=null;FUSE=null;KEYMAP={};
  return buildIndex(db,custom,overrides);
}

/* ════════ CONFIDENCE ════════ */
function confLabel(s){ return s>=.85?"high":s>=.60?"medium":"low"; }

/* ════════ EXPORT ════════ */
G.NLPEngine = { parse, buildIndex, rebuildIndex, confidenceLabel:confLabel, norm, fixTypos };

})(typeof window!=="undefined"?window:global);
