// What each kind of clause means for the person signing, in plain words. Fixed text: the model only picks which one applies.
// asks: the ways people ask about it, used to match a question to the right kind of clause.
export const CLAUSES = {
  renewal: { name: "It renews itself", means: "If nobody gives notice in time, you're in for another round.", asks: ["does it renew automatically", "will this contract renew itself", "how do I stop the renewal", "how much notice to not renew", "when do I have to give notice of non-renewal", "auto renewal"] },
  penalty: { name: "Leaving has a price", means: "A set sum falls due if the contract is broken or cut short.", asks: ["what happens if I cancel early", "is there a penalty", "early termination fee", "what do I pay if I leave", "liquidated damages", "cost of breaking the contract"] },
  no_cap: { name: "No limit on what you'd owe", means: "The usual ceiling on claims doesn't apply here.", asks: ["is my liability unlimited", "what isn't capped", "uncapped liability", "is there no limit on damages"] },
  non_compete: { name: "You can't compete", means: "It limits what business you can run, and where.", asks: ["can I open a competing business", "is there a non-compete", "can I work for a competitor", "can I start my own business", "am I allowed to compete"] },
  ip_goes: { name: "Your work becomes theirs", means: "Whoever creates it doesn't get to own it.", asks: ["who owns what I create", "do I keep my copyright", "who owns the intellectual property", "who owns my work", "do they own my designs"] },
  no_sue: { name: "You give up the right to sue", means: "Certain claims are off the table before anything goes wrong.", asks: ["can I sue them", "am I giving up the right to sue", "can I take them to court", "covenant not to sue"] },
  minimum: { name: "There's a minimum to buy", means: "You pay for a set amount, used or not.", asks: ["is there a minimum order", "how much do I have to buy", "minimum purchase", "what if I buy less", "minimum quantity"] },
  price: { name: "Prices are tied down", means: "It sets how far prices may move, and who decides.", asks: ["can they raise the price", "can the fees go up", "will the price increase", "price increase notice", "can they change the prices"] },
  walk_away: { name: "It can end without a reason", means: "Someone can walk away on notice. Check whether that's you or them.", asks: ["can they cancel at any time", "can I cancel any time", "can they end this without a reason", "how do I get out of this contract", "terminate for convenience", "how much notice to cancel"] },
  exclusive: { name: "You can only deal with them", means: "It ties someone to one supplier, one customer or one territory.", asks: ["can I buy from someone else", "is it exclusive", "can I use another supplier", "do I have to buy only from them", "exclusivity"] },
  share: { name: "They take a cut", means: "Part of the revenue or profit goes to the other side.", asks: ["do they take a percentage of my sales", "revenue share", "profit sharing", "what commission do they take", "do they get a cut"] },
  takeover: { name: "Selling up sets this off", means: "A new owner gives the other side rights it didn't have before.", asks: ["what happens if I sell my business", "change of control", "what if the company is acquired", "what if there is a new owner"] },
  first_refusal: { name: "They get first pick", means: "Before you deal with anyone else, you have to offer it to them.", asks: ["do they get first refusal", "right of first refusal", "do I have to offer it to them first"] },
  cap: { name: "What you can claim is capped", means: "However badly it goes wrong, this is the most anyone gets.", asks: ["what is the most they would pay", "limit of liability", "is their liability capped", "how much can I claim", "maximum liability", "what if the machine hurts someone"] },
  hush: { name: "You can't speak badly of them", means: "A bad review could break the contract.", asks: ["can I leave a bad review", "can I criticise them", "non-disparagement", "can I complain online", "what can I say about them in public"] },
  audit: { name: "They can check your books", means: "The other side may inspect records or walk the premises.", asks: ["can they inspect my records", "can they audit me", "can they come into my premises", "can they check my books", "do I have to keep records"] },
  after: { name: "It isn't over when it's over", means: "Some duties carry on after the contract ends.", asks: ["what happens after it ends", "obligations after termination", "what do I still owe after the contract ends", "what survives termination"] },
  forever: { name: "They can use it for good", means: "The license has no end date and can't be taken back.", asks: ["can they use my work forever", "is the license perpetual", "irrevocable license", "can I take back the license"] },
  no_poach: { name: "Hands off their people", means: "Hiring or approaching the other side's staff or customers isn't allowed.", asks: ["can I hire their staff", "can I hire their employees", "non-solicitation", "can I contact their customers"] },
  no_transfer: { name: "You can't pass it on", means: "Handing this contract to someone else needs permission.", asks: ["can I transfer this contract", "can I assign the agreement", "can someone else take over my contract", "can I pass it to someone else"] },
  warranty: { name: "The warranty runs out", means: "After this, a fault is yours to pay for.", asks: ["how long is the warranty", "what if it breaks", "is it guaranteed", "warranty period", "who pays for repairs"] },
  insurance: { name: "You have to be insured", means: "Cover at this level is a condition of the deal.", asks: ["do I need insurance", "what insurance is required", "how much insurance cover"] },
  law: { name: "Whose law applies", means: "Any fight happens under this law.", asks: ["which law applies", "where would a dispute be heard", "governing law", "which state's laws", "which court"] },
  ends: { name: "How long you're in", means: "This is the date or the length you're committing to.", asks: ["when does it end", "how long is the contract", "what is the term", "expiry date", "how long am I locked in", "when does it expire"] },
};

const MONEY = /\$\s?[\d,]+(?:\.\d+)?(?:\s?(?:million|billion))?/, PART = /\d+(?:\.\d+)?\s?%/;
const NUM = "(?:\\(\\s*(\\d+(?:\\.\\d+)?)\\s*\\)|\\b(\\d+|one|two|three|four|five|six|seven|ten|twelve|thirty|sixty|ninety))";
const TIME = new RegExp(NUM + "\\s*(?:-\\s*)?(?:(?:consecutive|successive|additional|business|calendar|working)\\s+)?(hour|day|week|month|year|mile)s?\\b", "gi");
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10, twelve: 12, thirty: 30, sixty: 60, ninety: 90 };
const FIRST = { cap: "money", penalty: "money", insurance: "money", share: "part", minimum: "count", renewal: "time", warranty: "time", non_compete: "time", no_poach: "time", walk_away: "time", audit: "time", after: "time", first_refusal: "time", ends: "time", price: "time" };
/** The figure worth reading in large type, taken from the line itself. */
export function figure(kind, text) {
  const want = FIRST[kind]; if (!want) return "";
  if (want === "money") return (text.match(MONEY) || [""])[0].replace(/\s/g, "");
  if (want === "part") return (text.match(PART) || [""])[0].replace(/\s/g, "");
  if (want === "count") { const m = text.match(/\((\d[\d,]*)\)\s+([a-z]+)/i); return m ? `${m[1]} ${m[2]}` : (text.match(MONEY) || [""])[0]; }
  const all = [...text.matchAll(TIME)].map(m => ({ n: +(m[1] || WORDS[m[2].toLowerCase()] || m[2]), unit: m[3].toLowerCase() })).filter(t => t.unit !== "mile");
  if (!all.length) return "";
  const t = kind === "renewal" ? all.find(t => t.unit === "day") || all.at(-1) : all[0];
  return `${t.n} ${t.unit}${t.n === 1 ? "" : "s"}`;
}
