// Finds the line that answers a question. Nothing is written by the model: the answer is always a line of the contract.
import { words } from "./reader.js";
import { CLAUSES } from "./clauses.js";

const STOP = new Set("a an the of to in on for and or is are be do does did can could will would should may might i we you they it this that my our your their them me us he she what when where who which how why if with by from at as any there s t have has had am was were than then so not no get got go going happen happens happened much many long need want tell about something anything someone people really still ever just into contract agreement doc document clause line".split(" "));
const stem = w => w.replace(/(?:ations?|ments?|ings?|ies|ied|ers?|ed|es|s|ly|al|e|y)$/, m => (w.length - m.length >= 3 ? "" : m));

// How people talk, and how contracts say it.
const SAYS = Object.fromEntries(`raise,hike,higher,up>increase|open>own operate|less,under,below>less|cheaper,lower>reduce decrease|price,cost,costs,rate,fee,fees,charge,charges>price fee charge rate|rent>fee monthly rental|due>due payable pay advance|review,reviews,criticise,criticize,complain,badmouth,insult,bad>disparage derogatory statement|online,twitter,instagram,tiktok,internet>online written public|own,owns,owner,ownership>title ownership property interest assigns|recipe,recipes,designs,design,logo,ideas,work,artwork>materials work intellectual copyright|cancel,quit,leave,exit,stop,end,ends,escape,out>terminate termination expiration expires|early>terminate termination before|sell,selling,sold>sells sale selling|buyer,acquired,bought>acquisition control merger|hire,poach,recruit>hire solicit employ|staff,workers,team,employee>employee personnel contractor|machine,device,hardware>equipment|break,breaks,broken,fix,fixes,faulty,repair,repairs>repair defective replace defects warranty|guarantee,guaranteed>warranty warrants|shop,store,office,place,building,site>premises location|walk,visit,come,enter,inspect,check>enter inspect access audit|books,records,accounts>books records|late,overdue>late interest due unpaid|penalty,fine,punish>penalty liquidated damages|sue,lawsuit>sue action claim suit|court,courts,judge,trial>courts dispute jurisdiction venue jury|law,laws,state>governed laws|photos,pictures,photo,picture,image>photographs images|percentage,percent,cut,share,commission>percent royalty revenue commission|sales,income,earnings>revenue sales|minimum,least>minimum less|maximum,most,limit,cap,capped>exceed limit maximum aggregate|pay,paid,owe,owed>pay payable owed amount|deposit>deposit|compete,competitor,competing,rival>compete competing competitive|business>business|renew,renews,renewal,automatically,rollover>renew renewal successive|notice>notice|transfer,assign,hand>assign transfer|insurance,insured,cover>insurance insured|secret,secrets,private,confidential>confidential disclose|exclusive,elsewhere,else,another>exclusively other|supplier,suppliers>supplier vendor|install,installed,setup,delivered,delivery>install deliver installation|move>move relocate|start,begin,starts>effective commence begins|tax,taxes>taxes|refund,refunds,return>refund return|change,changes,amend>amended modify update|signed,sign,signature>signed signature executed|hurt,hurts,injury,injured>injury harm indemnify liability|forever,permanent>perpetual irrevocable|data,personal>data personal information`
  .split("|").flatMap(l => { const [a, b] = l.split(">"); return a.split(",").map(w => [stem(w), b.split(" ").map(stem)]); }));

const keys = text => words(text).filter(w => !STOP.has(w) && w.length > 1);

export class Finder {
  constructor(reader, lines, chances) { // lines: the sentences; chances: for each, the chance of every kind of clause
    Object.assign(this, { reader, lines, chances });
    this.bags = lines.map(l => new Set(words(l).map(stem)));
    this.gists = lines.map(l => reader.gist(keys(l)));
    this.df = new Map(); for (const b of this.bags) for (const w of b) this.df.set(w, (this.df.get(w) || 0) + 1);
    this.asks = Finder.asks ||= Object.entries(CLAUSES).flatMap(([id, c]) => c.asks.map(q => ({ id, g: reader.gist(keys(q)), bag: new Set(keys(q).map(stem)), all: new Set(words(q).map(stem)) })));
  }
  /** How much a question sounds like the usual questions about each kind of clause. */
  about(q) {
    const g = this.reader.gist(keys(q)), bag = new Set(keys(q).map(stem)), all = new Set(words(q).map(stem)), out = {};
    for (const a of this.asks) {
      const both = [...bag].filter(w => a.bag.has(w)).length, rest = [...all].filter(w => a.all.has(w)).length;
      const overlap = both / Math.sqrt((bag.size || 1) * (a.bag.size || 1)), loose = rest / Math.sqrt(all.size * a.all.size), near = g && a.g ? dot(g, a.g) : 0;
      // "how long is it" has no telling words in it at all, so there the small words have to do
      out[a.id] = Math.max(out[a.id] || 0, bag.size ? overlap * 0.5 + loose * 0.15 + Math.max(0, near) * 0.35 : loose);
    }
    return Object.entries(out).sort((a, b) => b[1] - a[1]);
  }
  rare(w) { return Math.log(1 + this.lines.length / (0.6 + (this.df.get(w) || 0))); }
  find(q) {
    const list = [...new Set(keys(q))], g = this.reader.gist(list), kinds = this.about(q), { labels } = this.reader, defines = /\bmean|definition|defin/i.test(q);
    // each word of the question may be met by itself or by what contracts say instead
    const terms = list.map(w => { const s = stem(w), alt = (SAYS[s] || []).filter(a => a !== s && this.df.has(a)); return { s, alt, worth: this.df.has(s) ? this.rare(s) : alt.length ? Math.max(...alt.map(a => this.rare(a))) : 3.2 }; });
    const total = terms.reduce((a, t) => a + t.worth, 0) || 1;
    const scored = this.lines.map((l, i) => {
      const bag = this.bags[i]; let got = 0, met = 0;
      for (const t of terms) { const worth = Math.max(bag.has(t.s) ? t.worth : 0, ...t.alt.filter(a => bag.has(a)).map((a, _, all) => Math.min(t.worth, this.rare(a)) * Math.min(1, 0.72 + 0.14 * (all.length - 1))), 0); got += worth; met += worth > 0; }
      const near = g && this.gists[i] ? Math.max(0, dot(g, this.gists[i])) : 0;
      let kind = 0; for (const [id, a] of kinds.slice(0, 3)) kind = Math.max(kind, this.chances[i][labels.indexOf(id)] * Math.max(0, a - 0.28));
      const dull = (!defines && /^[\d.\s]*["\u201c][^"\u201d]+["\u201d] means\b/.test(l) ? 0.25 : 0) + bag.size * 0.0016 - (terms.length > 1 && met === terms.length ? 0.1 : 0); // a short line that meets every word is the best kind of answer
      return { i, score: (got / total) * 0.62 + near * 0.14 + kind * 1.15 - dull, kind };
    }).sort((a, b) => b.score - a.score);
    return { ...scored[0], sure: scored[0].score > 0.4, about: kinds[0][0], near: kinds[0][1], next: scored.slice(1, 3) };
  }
}
function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
