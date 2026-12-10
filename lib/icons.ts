// First matching keyword wins, so specific terms come before generic ones.
const MAP: [RegExp, string][] = [
  [/egg/i, "🥚"], [/infant|formula/i, "🍼"], [/milo/i, "🥤"], [/milk/i, "🥛"], [/rice cooker/i, "🍚"],
  [/hawker|economic rice/i, "🍛"], [/rice/i, "🍚"], [/oil/i, "🫗"], [/coffee/i, "☕"], [/chicken/i, "🍗"],
  [/salmon/i, "🐟"], [/pork/i, "🥩"], [/prawn/i, "🦐"], [/cheese/i, "🧀"], [/bread/i, "🍞"], [/noodle/i, "🍜"],
  [/vegetable/i, "🥬"], [/soft drink/i, "🥫"], [/water/i, "💧"], [/sim|smartphone/i, "📱"], [/broadband/i, "📶"],
  [/streaming/i, "📺"], [/petrol/i, "⛽"], [/travel card/i, "🚇"], [/car insurance/i, "🚗"], [/parking/i, "🅿️"],
  [/air-con/i, "❄️"], [/air purifier/i, "🌬️"], [/washing/i, "🫧"], [/refrigerator/i, "🧊"], [/electric/i, "💡"],
  [/town council/i, "🏢"], [/health insurance/i, "🩺"], [/dental/i, "🦷"], [/vitamin|paracetamol/i, "💊"],
  [/shoe/i, "👟"], [/gym/i, "🏋️"], [/preschool|childcare/i, "🎒"], [/diaper/i, "👶"], [/shampoo/i, "🧴"],
  [/dishwash|detergent|floor/i, "🧽"], [/tissue|toilet/i, "🧻"], [/toothpaste/i, "🪥"], [/haircut/i, "💇"],
];

export const iconFor = (name: string) => MAP.find(([re]) => re.test(name))?.[1] ?? "🛒";
