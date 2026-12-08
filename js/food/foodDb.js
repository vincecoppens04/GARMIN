/**
 * Offline food database for rough calorie estimates (no network, no paid API).
 * Values are typical per 100 g (or 100 ml) as eaten (cooked where relevant).
 * Rough on purpose: expect +-20-30% on a plate. English, Dutch and French names.
 *
 * f(id, aliases, kcal, carbs, protein, fat, portionGrams, units, opts)
 *   units: grams per named unit, e.g. { slice: 35, piece: 118 }
 *   opts.def: unit used when a count is given without a unit ("2 bananas") - default "portion"
 *   opts.dish: composite dish (lower confidence)
 */
const f = (id, aliases, kcal, c, p, fat, portion, units = {}, opts = {}) =>
  ({ id, aliases, per100: { kcal, c, p, f: fat }, portion, units, def: opts.def || "portion", dish: !!opts.dish });

export const FOODS = [
  // --- staples ---
  f("pasta", ["pasta", "spaghetti", "penne", "macaroni", "tagliatelle", "fusilli", "noodles", "noedels", "tortellini"], 158, 31, 5.8, 0.9, 350, { plate: 350, bowl: 300 }),
  f("rice", ["rice", "rijst", "riz", "basmati", "risotto rice"], 130, 28, 2.7, 0.3, 300, { plate: 300, bowl: 250 }),
  f("bread", ["bread", "brood", "pain", "toast", "boterham", "sneetje", "tartine", "baguette"], 250, 47, 9, 3, 70, { slice: 35, piece: 35, sandwich: 70 }, { def: "slice" }),
  f("bagel", ["bagel"], 250, 49, 10, 1.5, 95, { piece: 95 }, { def: "piece" }),
  f("wrap", ["wrap", "tortilla", "fajita"], 300, 50, 8, 7, 60, { piece: 60 }, { def: "piece" }),
  f("oats", ["oatmeal", "porridge", "oats", "havermout", "pap", "overnight oats"], 71, 12, 2.5, 1.5, 300, { bowl: 300 }),
  f("cereal", ["cereal", "muesli", "granola", "cornflakes", "cruesli", "ontbijtgranen", "corn flakes"], 380, 66, 9, 7, 60, { bowl: 60, handful: 30 }),
  f("potato", ["potato", "potatoes", "aardappel", "aardappelen", "patates", "pomme de terre", "mashed potato", "puree", "stoemp"], 85, 18, 2, 0.5, 250, { piece: 150 }, { def: "portion" }),
  f("fries", ["fries", "frietjes", "frieten", "friet", "frites", "chips and fries"], 312, 41, 3.4, 15, 150, { portion: 150 }),
  f("sweetpotato", ["sweet potato", "zoete aardappel", "patate douce"], 86, 20, 1.6, 0.1, 200),
  f("couscous", ["couscous", "bulgur", "quinoa"], 118, 23, 4, 0.7, 200),
  f("pancake", ["pancake", "pancakes", "pannenkoek", "pannenkoeken", "crepe", "crepes"], 227, 28, 6, 10, 80, { piece: 80 }, { def: "piece" }),
  f("waffle", ["waffle", "wafel", "wafels", "gaufre", "belgian waffle"], 290, 37, 6, 13, 75, { piece: 75 }, { def: "piece" }),
  f("croissant", ["croissant", "croissants", "koffiekoek", "pain au chocolat", "chocoladebroodje", "couque"], 406, 45, 8, 21, 60, { piece: 60 }, { def: "piece" }),
  f("ricecake", ["rice cake", "rijstwafel", "rijstwafels"], 387, 82, 8, 2.8, 9, { piece: 9 }, { def: "piece" }),
  f("cracker", ["cracker", "crackers", "beschuit", "knackebrod"], 420, 70, 10, 10, 30, { piece: 8 }),

  // --- fruit & veg ---
  f("banana", ["banana", "bananas", "banaan", "bananen", "banane"], 89, 23, 1.1, 0.3, 118, { piece: 118 }, { def: "piece" }),
  f("apple", ["apple", "appel", "appels", "pomme"], 52, 14, 0.3, 0.2, 180, { piece: 180 }, { def: "piece" }),
  f("orange", ["orange", "sinaasappel", "mandarin", "clementine", "mandarijn", "orange fruit"], 47, 12, 0.9, 0.1, 150, { piece: 150 }, { def: "piece" }),
  f("pear", ["pear", "peer", "poire"], 57, 15, 0.4, 0.1, 180, { piece: 180 }, { def: "piece" }),
  f("kiwi", ["kiwi"], 61, 15, 1.1, 0.5, 70, { piece: 70 }, { def: "piece" }),
  f("grapes", ["grapes", "druiven", "raisin frais"], 69, 18, 0.7, 0.2, 100, { handful: 80 }),
  f("berries", ["berries", "strawberries", "blueberries", "raspberries", "aardbeien", "bosbessen", "frambozen", "fruits rouges"], 45, 10, 0.8, 0.3, 100, { handful: 80 }),
  f("mango", ["mango", "pineapple", "ananas", "melon", "watermelon", "meloen", "watermeloen", "peach", "perzik", "fruit salad", "fruitsalade"], 50, 12.5, 0.7, 0.2, 200),
  f("dates", ["dates", "dadels", "dattes"], 282, 75, 2.5, 0.4, 48, { piece: 24 }, { def: "piece" }),
  f("driedfruit", ["raisins", "rozijnen", "dried fruit", "gedroogd fruit", "dried apricots", "abrikozen"], 299, 75, 3, 0.5, 40, { handful: 30 }),
  f("vegetables", ["vegetables", "veggies", "groenten", "legumes", "broccoli", "carrot", "carrots", "wortel", "wortelen", "spinach", "spinazie", "green beans", "boontjes", "cauliflower", "bloemkool", "peas", "erwten", "corn", "mais", "pepper", "paprika", "zucchini", "courgette"], 35, 6, 2, 0.4, 200),
  f("tomato", ["tomato", "tomatoes", "tomaat", "tomaten", "cucumber", "komkommer"], 18, 3.9, 0.9, 0.2, 120, { piece: 120 }, { def: "piece" }),
  f("salad", ["salad", "salade", "sla", "lettuce", "mixed salad", "side salad"], 60, 5, 2, 4, 200, { bowl: 200 }),
  f("avocado", ["avocado"], 160, 9, 2, 15, 100, { piece: 100 }, { def: "piece" }),

  // --- dairy & eggs ---
  f("yoghurt", ["yoghurt", "yogurt", "yoghurts", "yogurts", "yaourt", "yoghurtje", "fruit yoghurt", "natural yoghurt", "fruityoghurt"], 63, 5, 3.8, 3.2, 125, { pot: 125, piece: 125, cup: 245 }, { def: "pot" }),
  f("skyr", ["skyr", "greek yoghurt", "greek yogurt", "griekse yoghurt", "kwark", "quark", "fromage blanc", "cottage cheese", "hüttenkäse"], 80, 4, 11, 1.5, 150, { pot: 150, piece: 150 }, { def: "pot" }),
  f("milk", ["milk", "melk", "lait", "semi-skimmed milk", "volle melk", "halfvolle melk"], 46, 4.8, 3.4, 1.5, 250, { glass: 250, cup: 240, bowl: 150 }),
  f("chocmilk", ["chocolate milk", "chocomelk", "cacao", "lait chocolaté"], 83, 11, 3.4, 2.4, 250, { glass: 250, bottle: 250 }),
  f("cheese", ["cheese", "kaas", "fromage", "gouda", "cheddar", "parmesan", "brie", "emmental", "camembert"], 350, 1, 25, 28, 30, { slice: 25, piece: 25 }, { def: "slice" }),
  f("mozzarella", ["mozzarella", "feta", "halloumi"], 280, 2, 22, 22, 60),
  f("icecream", ["ice cream", "ijs", "glace", "gelato", "ijsje"], 207, 24, 3.5, 11, 130, { scoop: 65 }, { def: "scoop" }),
  f("butter", ["butter", "boter", "beurre", "margarine"], 717, 0.1, 0.9, 81, 10, { tsp: 5, tbsp: 14, piece: 10 }, { def: "tsp" }),
  f("egg", ["egg", "eggs", "ei", "eieren", "oeuf", "oeufs", "boiled egg", "fried egg", "scrambled eggs", "roerei"], 143, 0.7, 12.6, 9.5, 55, { piece: 55 }, { def: "piece" }),
  f("omelette", ["omelette", "omelet"], 154, 0.6, 11, 12, 130, { piece: 130 }, { def: "portion" }),

  // --- protein ---
  f("chicken", ["chicken", "kip", "kippenfilet", "poulet", "kipfilet", "turkey", "kalkoen", "dinde"], 165, 0, 31, 3.6, 150),
  f("beef", ["beef", "steak", "rundvlees", "biefstuk", "boeuf", "lamb", "lamsvlees", "vlees", "meat", "viande", "pork", "varkensvlees", "porc", "schnitzel"], 230, 0, 26, 14, 150),
  f("mince", ["minced meat", "gehakt", "mince", "meatballs", "balletjes", "ballekes", "viandes hachée", "burger patty"], 250, 0, 26, 17, 120),
  f("ham", ["ham", "jambon", "salami", "filet americain", "preparé", "cold cuts", "beleg", "vleesbeleg"], 145, 1.5, 21, 6, 40, { slice: 20, piece: 20 }, { def: "slice" }),
  f("bacon", ["bacon", "spek"], 541, 1.4, 37, 42, 24, { slice: 8, piece: 8 }, { def: "slice" }),
  f("sausage", ["sausage", "worst", "saucisse", "braadworst", "hot dog", "hotdog", "chipolata"], 300, 2, 12, 27, 140, { piece: 70 }, { def: "piece" }),
  f("fish", ["fish", "vis", "poisson", "cod", "kabeljauw", "white fish", "witte vis", "pollock"], 100, 0, 20, 2, 150),
  f("salmon", ["salmon", "zalm", "saumon", "mackerel", "makreel", "sardines", "haring"], 208, 0, 20, 13, 150),
  f("tuna", ["tuna", "tonijn", "thon"], 116, 0, 26, 1, 120, { can: 120 }),
  f("shrimp", ["shrimp", "garnalen", "crevettes", "prawns", "scampi"], 99, 0.2, 24, 0.3, 120),
  f("tofu", ["tofu", "tempeh", "vegetarian burger", "veggie burger"], 120, 3, 12, 7, 120),
  f("beans", ["beans", "bonen", "lentils", "linzen", "lentilles", "kidney beans", "baked beans", "witte bonen", "chickpeas", "kikkererwten"], 125, 20, 9, 1.2, 200),
  f("hummus", ["hummus", "houmous", "guacamole"], 166, 14, 8, 10, 45, { tbsp: 15 }, { def: "tbsp" }),
  f("protshake", ["protein shake", "proteine shake", "whey", "shake", "recovery shake", "proteinshake"], 50, 3, 8, 0.7, 300, { glass: 300, bottle: 330, scoop: 300, portion: 300 }),
  f("protbar", ["protein bar", "proteine reep", "protein reep"], 367, 35, 33, 10, 55, { piece: 55, bar: 55 }, { def: "bar" }),

  // --- fats, nuts, sweets ---
  f("nuts", ["nuts", "noten", "noix", "almonds", "amandelen", "walnuts", "walnoten", "cashews", "cashewnoten", "peanuts", "pinda's", "pindas", "pistachios", "mixed nuts"], 600, 15, 22, 52, 30, { handful: 30 }, { def: "handful" }),
  f("pnutbutter", ["peanut butter", "pindakaas", "beurre de cacahuète", "almond butter", "notenpasta"], 600, 20, 25, 50, 16, { tbsp: 16, tsp: 5 }, { def: "tbsp" }),
  f("oil", ["olive oil", "olijfolie", "oil", "olie", "huile", "dressing"], 884, 0, 0, 100, 14, { tbsp: 14, tsp: 5 }, { def: "tbsp" }),
  f("chocolate", ["chocolate", "chocolade", "chocolat", "choco", "chocolate bar", "chocoladereep", "snickers", "mars", "twix", "kitkat", "reep"], 540, 58, 6, 31, 40, { square: 10, bar: 45, piece: 10 }, { def: "square" }),
  f("nutella", ["nutella", "choco spread", "chocopasta", "choco spread"], 539, 57.5, 6.3, 31, 15, { tbsp: 15, tsp: 5 }, { def: "tbsp" }),
  f("honey", ["honey", "honing", "miel", "jam", "confituur", "confiture", "syrup", "siroop", "stroop", "speculoospasta", "speculoos spread"], 290, 75, 0.4, 0.1, 20, { tbsp: 20, tsp: 7 }, { def: "tbsp" }),
  f("cookie", ["cookie", "cookies", "koekje", "koekjes", "biscuit", "biscuits", "speculoos", "lotus", "biscuitje", "koek"], 480, 65, 6, 22, 15, { piece: 15 }, { def: "piece" }),
  f("cake", ["cake", "gebak", "taart", "muffin", "brownie", "donut", "doughnut", "cupcake", "gâteau", "pie", "appeltaart", "tiramisu"], 380, 50, 5, 18, 90, { slice: 90, piece: 90 }, { def: "slice" }),
  f("candy", ["candy", "snoep", "bonbons", "gummies", "wine gums", "winegums", "haribo", "sweets", "drop", "lollies"], 340, 77, 5, 0.1, 30, { handful: 30 }),
  f("chips", ["crisps", "chips bag", "potato chips", "paprika chips", "zakje chips", "doritos"], 536, 53, 6.6, 34, 40, { handful: 30, piece: 40 }),
  f("popcorn", ["popcorn"], 387, 78, 13, 4.5, 30, { handful: 20, bowl: 30 }),

  // --- sports nutrition ---
  f("gel", ["gel", "energy gel", "gels", "energiegel", "sis gel", "maurten gel"], 250, 62, 0, 0, 40, { piece: 40, gel: 40 }, { def: "gel" }),
  f("energybar", ["energy bar", "energiereep", "muesli bar", "mueslireep", "cereal bar", "granola bar", "flapjack", "clif bar", "rice bar"], 400, 65, 8, 10, 50, { piece: 50, bar: 50 }, { def: "bar" }),
  f("sportsdrink", ["sports drink", "isotonic", "isostar", "powerade", "gatorade", "sportdrank", "energy drink drink", "carb drink", "drink mix"], 26, 6.5, 0, 0, 500, { bottle: 500, glass: 250, can: 250 }),
  f("cola", ["cola", "coke", "fanta", "sprite", "soda", "lemonade", "limonade", "ice tea", "icetea", "fristi", "red bull", "energy drink", "redbull", "frisdrank"], 42, 10.6, 0, 0, 330, { can: 330, bottle: 500, glass: 250 }),
  f("juice", ["juice", "sap", "jus", "orange juice", "appelsap", "multivruchtensap", "smoothie", "jus d'orange"], 46, 10.5, 0.7, 0.2, 250, { glass: 250, bottle: 330 }),

  // --- drinks ---
  f("coffee", ["coffee", "koffie", "café", "espresso", "americano", "black coffee", "tea", "thee", "thé", "water", "eau", "tap water", "sparkling water", "bruiswater", "plat water"], 1, 0, 0.1, 0, 200, { cup: 200, glass: 250, bottle: 500 }),
  f("latte", ["latte", "cappuccino", "koffie verkeerd", "flat white", "latte macchiato", "coffee with milk", "koffie met melk", "café au lait"], 40, 3.5, 2.5, 1.8, 250, { cup: 250, glass: 300 }),
  f("beer", ["beer", "bier", "bière", "pils", "pint", "lager", "pintje", "witbier", "pilsner"], 43, 3.6, 0.5, 0, 250, { glass: 250, bottle: 330, can: 330, pint: 500 }),
  f("strongbeer", ["tripel", "triple", "trappist", "duvel", "westmalle", "leffe", "chimay", "kriek", "belgian beer", "dubbel"], 65, 4.5, 0.6, 0, 330, { glass: 330, bottle: 330 }),
  f("wine", ["wine", "wijn", "vin", "red wine", "white wine", "rosé", "prosecco", "cava", "champagne"], 83, 2.6, 0.1, 0, 150, { glass: 150, bottle: 750 }),
  f("spirits", ["whisky", "vodka", "gin", "rum", "jenever", "cocktail", "aperol", "spritz"], 150, 8, 0, 0, 60, { glass: 60, piece: 60 }),

  // --- meals / dishes (rougher) ---
  f("soup", ["soup", "soep", "soupe", "tomato soup", "tomatensoep", "pompoensoep", "bouillon"], 45, 5, 2, 1.8, 300, { bowl: 300, cup: 250 }, { dish: true }),
  f("pizza", ["pizza", "pizza's", "pizzas", "margherita", "calzone"], 266, 33, 11, 10, 350, { slice: 110, piece: 110 }, { dish: true }),
  f("burger", ["burger", "hamburger", "cheeseburger", "big mac"], 250, 22, 13, 12, 220, { piece: 220 }, { dish: true, def: "piece" }),
  f("lasagne", ["lasagne", "lasagna", "cannelloni", "moussaka"], 140, 13, 7, 6, 350, { plate: 350 }, { dish: true }),
  f("bolognese", ["spaghetti bolognese", "spaghetti bolo", "pasta bolognese", "bolognese", "spaghetti carbonara", "carbonara", "pasta carbonara", "pasta with sauce", "pasta met saus", "mac and cheese", "mac_and_cheese", "macaroni and cheese"], 150, 18, 8, 5, 400, { plate: 400 }, { dish: true }),
  f("stew", ["stew", "stoofvlees", "stoverij", "carbonade", "vol-au-vent", "waterzooi", "chili", "chilli con carne", "curry", "goulash", "beef stew"], 150, 6, 13, 8, 300, { plate: 300, bowl: 300 }, { dish: true }),
  f("risotto", ["risotto", "paella", "nasi", "fried rice", "bami", "pad thai", "stir fry", "wok"], 160, 24, 6, 4.5, 350, { plate: 350 }, { dish: true }),
  f("sushi", ["sushi", "maki", "sashimi", "nigiri"], 150, 28, 6, 1.5, 180, { piece: 30 }, { dish: true }),
  f("burrito", ["burrito", "kebab", "durum", "dürüm", "shawarma", "döner", "doner", "taco", "tacos", "fajitas", "quesadilla"], 200, 22, 10, 8, 300, { piece: 300 }, { dish: true, def: "piece" }),
  f("sandwich", ["sandwich", "panini", "croque monsieur", "croque", "club sandwich", "broodje", "sub", "baguette sandwich", "belegd broodje"], 250, 28, 12, 10, 200, { piece: 200 }, { dish: true, def: "piece" }),
  f("quiche", ["quiche", "tarte", "pie quiche", "pastry", "saucijzenbroodje", "worstenbroodje", "pastei"], 270, 22, 9, 16, 150, { piece: 150 }, { dish: true }),
  f("mayo", ["mayonnaise", "mayo", "ketchup", "sauce", "saus", "sauce andalouse", "samurai", "pickles"], 400, 15, 1, 38, 15, { tbsp: 15 }, { def: "tbsp" }),
];
