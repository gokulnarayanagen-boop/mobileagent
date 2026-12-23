/**
 * Everyday things people write down when they pay: "noodles", "auto", "soap".
 * items.ts does the matching; plurals are found from the single form and the
 * other way round. Shops have a list of their own (shopWords.ts), and what
 * neither knows is left to the AI model on the phone.
 */
import type { ExpenseCategory } from './shopWords';

type Lists = Partial<Record<ExpenseCategory, string>>;

/** Several words are looked for together, and count for more than one alone: "water bill" is not "water". */
export const itemWords: Lists = {
  Food: `
    food, breakfast, brunch, lunch, dinner, supper, snack, tiffin, treat, buffet, takeaway, catering, canteen, mess bill, mess fee, hotel, restaurant, cafe,
    noodle, maggi, ramen, pasta, macaroni, spaghetti, lasagna, pizza, burger, sandwich, wrap, roll, frankie, shawarma, kebab, kabab, tikka, tandoori, barbecue,
    fried chicken, grilled chicken, grill chicken, butter chicken, chilli chicken, tandoori chicken, kfc chicken, chicken 65, chicken wing, chicken lollipop,
    leg piece, nugget, hot dog, hotdog, taco, burrito, nacho, fry, french fries, sushi, dimsum, dim sum, dumpling, momo, manchurian, manchuria, chilli paneer,
    fried rice, curd rice, lemon rice, egg rice, veg rice, chicken rice, jeera rice, sambar rice, dal rice, rice plate, biryani, biriyani, briyani, biriani,
    pulao, pulav, khichdi, haleem, mandi, meal, thali, roti, chapati, chapathi, chapathis, phulka, naan, kulcha, paratha, parotta, porotta, puri, poori,
    bhatura, bhature, chole, rajma, curry, gravy, sambar, rasam, chutney, dosa, dosai, idli, idly, vada, vadai, wada, upma, uttapam, pesarattu, punugulu,
    bonda, bajji, pakoda, pakora, pakodi, bhaji, bhajiya, pav, pav bhaji, vada pav, dabeli, misal, poha, dhokla, thepla, fafda, jalebi, kachori, samosa, chaat,
    chat bhandar, pani puri, panipuri, golgappa, puchka, bhel, bhel puri, tikki, cutlet, puff, patty, omelette, omelet, boiled egg, egg bhurji, bhurji, soup,
    salad, sprout, corn, sweet corn, popcorn, peanut, murukku, chikki, mixture, namkeen, bhujia, sev, chip, lays, kurkure, wafer, biscuit, cookie, oreo,
    parle g, rusk, cake, pastry, cupcake, muffin, brownie, donut, doughnut, croissant, bun, waffle, pancake, pie, garlic bread, ice cream, icecream, kulfi,
    falooda, gelato, sundae, milkshake, milk shake, shake, smoothie, lassi, buttermilk, butter milk, chaas, majjiga, badam milk, rose milk, flavoured milk,
    juice, coconut water, tender coconut, lemonade, nimbu pani, soda, cool drink, cooldrink, cold drink, soft drink, coke, coca cola, pepsi, sprite, thums up,
    thumbs up, fanta, limca, maaza, frooti, mountain dew, 7up, 7 up, red bull, energy drink, water bottle, mineral water, bisleri, tea, chai, coffee,
    cappuccino, latte, espresso, chocolate, dairy milk, kitkat, 5 star, candy, toffee, eclair, chewing gum, bubble gum, chewingum, sweet, mithai, laddu,
    laddoo, ladoo, barfi, burfi, gulab jamun, rasgulla, rasmalai, kaju katli, mysore pak, halwa, kheer, payasam, peda, soan papdi, bobbatlu, kova, paan, beer,
    wine, whisky, whiskey, vodka, rum, brandy, breezer, alcohol, liquor, cocktail, mocktail, drink, daaru, daru, toddy, platter, bubble tea, boba, poke bowl,
    acai bowl, smoothie bowl, matcha, kombucha, cold brew, iced tea, green tea, black coffee, filter kaapi, kaapi, kapi, nimbu soda, goli soda, sugarcane,
    sugarcane juice, ganne ka ras, sherbet, sharbat, jigarthanda, thandai, gavvalu, ariselu, sakinalu, chegodilu, chekkalu, kajjikayalu, putharekulu,
    pootharekulu, garelu, bobbattu, sunnundalu, double ka meetha, qubani, irani chai, osmania, zinger, mcflurry, whopper, happy meal, bruschetta, tiramisu,
    cheesecake, cheese cake, macaron, mousse, pudding, custard, litti chokha, litti, thukpa, appam, puttu, idiyappam, bisi bele bath, chitranna, pulihora,
    neer dosa, akki roti, ragi mudda, sangati, mudda pappu, kothu parotta, chettinad, kadhi, kofta, palak paneer, paneer butter masala, seekh, galouti, nihari,
    paya, kheema pav, keema pav, egg puff, veg puff, curry puff, spring roll, kathi roll, egg roll, quesadilla, ribs, tempura, bento, kimchi, tteokbokki,
    falafel, risotto, ravioli, gnocchi, subway, footlong, fish fry, chicken fry, prawn fry, mutton fry, apollo fish, tandoor, dessert, sweet box, energy bar,
    granola bar, trail mix, makhana chips, banana chips, papdi, mathri, shakkarpara, gajak, revdi, chana masala, chhole bhature, aloo paratha, aloo tikki,
    dahi vada, dahi puri, sev puri, raj kachori, mirchi bajji, mirapakaya bajji, onion pakoda, kanda bhaji, sabudana, sabudana khichdi, bun maska,
    bun butter jam, french toast, scrambled egg, bacon, midnight snack, evening snack, team lunch, team dinner, office lunch, dhaba, udupi, darshini, bakery,
    juice shop, tea stall, tapri, zomato gold, swiggy one, scotch, gin, tequila, champagne, hookah,
    bharta, baingan bharta, bamboo chicken, masala papad, sundal, dal pakwan, kinley, aquafina, water bottles, waffle cone, malai chaap, churros, baklava, kunafa, nachos, ice gola, gola, chuski, badusha, motichoor, mixture packet`,

  Groceries: `
    grocery, kirana, ration, provision, vegetable, veggie, sabzi, sabji, subzi, tarkari, kooragayalu, kuragayalu, fruit, pandlu, tomato, onion, potato, aloo,
    carrot, bean, brinjal, baingan, vankaya, lady finger, ladies finger, okra, bhindi, bendakaya, cabbage, cauliflower, gobi, capsicum, cucumber, dosakaya,
    beetroot, radish, mooli, pumpkin, gourd, drumstick, spinach, palak, palakura, methi, coriander, kothimeera, kothmir, dhania, pudina, mint leaves,
    curry leaves, karivepaku, chilli, chili, mirchi, ginger, adrak, allam, garlic, vellulli, lemon, nimbu, mushroom, pea, broccoli, avocado, sweet potato,
    banana, apple, orange, mango, grape, papaya, watermelon, water melon, muskmelon, pineapple, guava, pomegranate, sapota, chikoo, kiwi, strawberry,
    dragon fruit, custard apple, jackfruit, coconut, kobbari, dry fruit, dryfruit, almond, badam, cashew, kaju, raisin, kismis, pista, pistachio, walnut,
    makhana, milk, milk packet, milk powder, doodh, paalu, palu, curd, perugu, dahi, yogurt, yoghurt, butter, ghee, neyyi, cheese, paneer, fresh cream, bread,
    egg, guddu, gudlu, anda, rice, biyyam, chawal, basmati, atta, wheat, maida, rava, sooji, suji, besan, flour, cornflour, corn flour, dal, dhal, pappu,
    pulse, lentil, sugar, panchadara, cheeni, jaggery, bellam, salt, uppu, namak, oil, cooking oil, nune, masala, spice, turmeric, haldi, pasupu, jeera, cumin,
    black pepper, mustard seed, cardamom, elaichi, clove, cinnamon, tamarind, chintapandu, pickle, achar, avakaya, papad, appadam, sauce, ketchup, mayonnaise,
    mayo, jam, honey, peanut butter, vinegar, baking soda, baking powder, oats, oat, cornflakes, corn flakes, muesli, cereal, vermicelli, semiya, tea powder,
    tea leaves, coffee powder, coffee beans, horlicks, bournvita, boost, complan, baby food, cerelac, chicken, mutton, lamb, beef, pork, meat, keema, fish,
    chepa, chepalu, prawn, royyalu, shrimp, crab, sausage, ice cube, water can, water tin, detergent, surf, surf excel, ariel, washing powder, dishwash,
    dish wash, dish soap, vim, harpic, lizol, phenyl, toilet cleaner, floor cleaner, tissue, tissue paper, toilet paper, toilet roll, napkin, garbage bag,
    garbage cover, dustbin cover, foil, matchbox, match box, candle, agarbatti, agarbathi, incense, camphor, pooja item, puja item, pooja samagri,
    puja samagri, mosquito coil, mosquito repellent, good knight, scrubber, broom, mop, quinoa, tofu, hummus, tahini, zucchini, lettuce, celery, asparagus,
    leek, spring onion, tinda, karela, lauki, turai, tori, parwal, beerakaya, sorakaya, dondakaya, kakarakaya, potlakaya, chikkudukaya, mulakkada, mamidikaya,
    aratikaya, bangaladumpa, ullipaya, ullipayalu, nimmakaya, thotakura, gongura, bachalikura, munagaku, vegetables bill, arbi, arvi, yam, suran, colocasia,
    turnip, plum, jamun, lychee, litchi, cherry, berry, blueberry, raspberry, apricot, peach, pear, fig, anjeer, avacado, sitaphal, seethaphalam, sitafal,
    mosambi, sweet lime, orange juice pack, nectarine, tangerine, amla, usiri, ber, regu pandlu, millet, jowar, jonna, bajra, sajja, ragi, korralu, daliya,
    dalia, poha packet, atukulu, soya chunk, soya, soyabean, tur, toor dal, moong, urad, minapappu, kandipappu, pesarapappu, chana, chana dal, senaga pappu,
    rajma packet, lobia, hing, asafoetida, inguva, ajwain, saffron, kesar, bay leaf, star anise, nutmeg, kasuri methi, garam masala, chicken masala,
    sambar powder, rasam powder, chilli powder, chili powder, karam, dhaniya powder, saunf, fennel, til, sesame, flax seed, chia seed, pumpkin seed,
    sunflower seed, poppy seed, yeast, cocoa, cocoa powder, choco powder, vanilla essence, condensed milk, almond milk, soy milk, soya milk, oat milk,
    whipping cream, mozzarella, cheese slice, margarine, vanaspati, dalda, coconut oil, groundnut oil, sunflower oil, mustard oil, olive oil, sesame oil,
    gingelly oil, rice bran oil, rock salt, sendha namak, brown sugar, palm jaggery, corn starch, custard powder, instant noodles, frozen food, frozen peas,
    green peas, ready to eat, bread loaf, milk bread, idli rava, idli batter, dosa batter, batter, idli rice, sona masoori, ponni rice, brown rice, poultry,
    country chicken, boneless chicken, chicken breast, goat meat, squid, lobster, salmon, tuna, pomfret, rohu, dry fish, anchovy, dishwasher tablet,
    naphthalene, naphthalene ball, room freshener, air freshener, odonil, hit spray, mortein, all out, allout, colin, glass cleaner, sponge, dish sponge,
    scotch brite, cling film, cling wrap, aluminium foil, silver foil, butter paper, bleaching powder, fabric softener, washing soda, washing liquid,
    laundry detergent, dish bar, pitambari, drain cleaner, drainex, toilet brush, floor wiper, mop stick, kitchen towel, kitchen roll, paper napkin,
    paper plate, paper cup, disposable plate, disposable glass, zip lock, trash bag, toothpick, dhoop, diya oil, kumkum, vibhuti, pooja flowers,
    pachimirchi, pachi mirchi, mosquito refill, all out refill, rosemary, thyme, oregano, chilli flakes, paprika, kale, couscous, rasna, tang, nutella, charcoal, steel wool`,

  Transport: `
    petrol, diesel, fuel, cng, ev charging, auto, autorickshaw, auto rickshaw, rickshaw, cab, taxi, uber, ola, rapido, bus, metro, metro card, metro recharge,
    train, railway, platform ticket, toll, fastag, fast tag, parking, puncture, puncher, tyre, tire, engine oil, oil change, coolant, bike service,
    car service, bike servicing, car servicing, vehicle service, scooty service, scooty servicing, bike wash, car wash, water wash, bike repair, car repair,
    scooter repair, cycle repair, mechanic, brake, clutch, bike chain, spare part, bike part, car battery, bike battery, bike rent, car rent, bike rental,
    car rental, cycle rent, driving licence, driving license, licence, license, driving class, driving school, pollution check, puc, fare, commute, ferry,
    porter, wheel alignment, number plate, buses, e rickshaw, erickshaw, tuk tuk, tempo, share auto, shared auto, shared cab, share cab, namma yatri, blusmart,
    indrive, yulu, vogo, bmtc, tsrtc, apsrtc, ksrtc, local train, local train pass, monthly pass, season ticket, bus ticket, train ticket, metro ticket,
    auto fare, cab fare, bus fare, air filling, tyre air, nitrogen air, bike polish, car polish, clutch wire, brake pad, brake shoe, brake wire, brake oil,
    chain lube, chain lubricant, spark plug, seat cover, wiper blade, headlight, side mirror, silencer, battery jumpstart, jumpstart, jump start, towing,
    tow truck, rc renewal, rc transfer, charging station, ev charge, petrol bunk, petrol pump, fuel top up, premium petrol, bike emi check, denting,
    denting painting, vehicle repair, garage, oil service, general service, car detailing, foam wash, tyre change, tyre rotation, learner licence, llr,
    dl renewal, driving test, vehicle registration, green tax, road tax, toll gate, toll plaza,
    car cleaning, bike cleaning, gearbox, radiator, carburetor, dashcam, dash cam, chauffeur, silencer repair`,

  Shopping: `
    clothes, clothing, cloth, dress, shirt, t shirt, tshirt, pant, trouser, jeans, shorts, track pant, jogger, legging, kurti, kurta, kurthi, saree, sari,
    lehenga, salwar, chudidar, dupatta, blouse, skirt, gown, suit, blazer, jacket, hoodie, sweater, sweatshirt, raincoat, rain coat, umbrella, coat, lungi,
    dhoti, panche, nightwear, innerwear, inner wear, underwear, bra, banian, baniyan, brief, boxer, sock, shoe, sneaker, sandal, slipper, chappal, chappals,
    heels, flip flop, crocs, belt, cap, hat, scarf, glove, handkerchief, hanky, watch, smartwatch, wallet, purse, handbag, backpack, school bag, college bag,
    laptop bag, luggage, suitcase, trolley bag, sunglass, goggles, spectacle, specs, jewellery, jewelry, earring, ring, necklace, bangle, bracelet, anklet,
    gold, silver, diamond, gift, greeting card, birthday card, bouquet, flower, garland, rose, toy, doll, teddy, balloon, decoration, cracker, firework, phone,
    mobile, iphone, smartphone, ipad, laptop, computer, monitor, keyboard, mouse, printer, ink cartridge, pendrive, pen drive, hard disk, ssd, memory card,
    sd card, charger, cable, adapter, power bank, powerbank, earphone, earbud, airpods, headphone, headset, speaker, phone cover, phone case, back cover,
    mobile cover, screen guard, tempered glass, camera, tripod, phone repair, mobile repair, screen repair, laptop repair, samsung tablet, tablet cover, tv,
    television, fridge, refrigerator, washing machine, ac, air conditioner, cooler, fan, bulb, tube light, tubelight, battery, extension box, extension board,
    iron box, mixer, mixie, grinder, geyser, heater, kettle, stove, gas stove, induction, cooker, oven, microwave, toaster, vacuum cleaner, water purifier,
    water filter, furniture, chair, table, sofa, bed, cot, mattress, pillow, bedsheet, bed sheet, blanket, quilt, curtain, carpet, mat, doormat, towel, mirror,
    rack, cupboard, almirah, wardrobe, clock, lamp, plant, flower pot, fish tank, bucket, dustbin, hanger, knife, kadai, tawa, vessel, utensil, lunch box,
    tiffin box, steel bottle, flask, thermos, coffee mug, mosquito net, hammer, screwdriver, screw, paint, cement, sand, brick, tile, plywood, rope, lock,
    duplicate key, bat, cricket bat, cricket ball, ball, football, racket, shuttlecock, cycle, bicycle, dumbbell, guitar, diaper, helmet, wallpaper,
    photo frame, roti maker, coffee maker, airfryer, air fryer, hoverboard, ps5, playstation, xbox, nintendo, joystick, webcam, router, modem, hdmi, usb hub,
    type c, otg, ring light, soundbar, sound bar, home theatre, home theater, kindle, fitbit, fitness band, smart band, smart bulb, alexa, echo dot, drone,
    gopro, mobile stand, laptop stand, stylus, graphics card, ram stick, 8gb ram, 16gb ram, motherboard, cpu, inverter, stabilizer, stabiliser, drill machine, pliers, wrench, spanner,
    tape measure, measuring tape, wall hook, shoe rack, shoe polish, bean bag, mosquito bat, yoga mat, badminton racquet, racquet, tennis ball, skipping rope,
    treadmill, jersey, swimsuit, swimwear, bikini, pyjama, pajama, night suit, night dress, nighty, petticoat, sherwani, lehnga, veshti, churidar, chunni,
    burqa, hijab, abaya, cardigan, thermals, bow tie, cufflink, mangalsutra, toe ring, nose ring, nose pin, pendant, locket, payal, rakhi, diya, rangoli,
    christmas tree, santa costume, costume, fancy dress, lego, barbie, puzzle, rubik cube, board game, uno cards, playing cards, soft toy, toy car, remote car,
    pram, stroller, baby clothes, feeding bottle, huggies, pampers, mamypoko, diapers, baby wipes, storage box, organiser, organizer, bookshelf, study table,
    dining table, office chair, recliner, cushion, pillow cover, table cloth, tablecloth, door curtain, bed cover, comforter, bath mat, soap dish, soap case,
    dish rack, tupperware, casserole, pressure cooker, frying pan, non stick pan, tea cup, coffee cup, wine glass, steel plate, dinner set, cutlery,
    chopping board, peeler, grater, hand blender, blender, juicer, chopper, electric kettle, induction stove, rice cooker, water heater, room heater,
    table fan, ceiling fan, exhaust fan, led bulb, led light, fairy lights, string lights, extension cord, switch board, adhesive hook, double tape, fevikwik,
    m seal, glue gun, nail polish stand, key chain, keychain, riding jacket, riding gloves, bike cover, car perfume, phone stand, car mount, second hand phone,
    olx, sofa cover, laptop sleeve, travel pillow, water bag, tent, torch, power strip, manure, gamla, seeds packet, watering can, aquarium fish,
    lighter, gas lighter, steel water bottle, water bottle steel, waffle iron, soldering iron, macbook, loafers, humidifier, telescope, binoculars, raspberry pi, hearing machine`,

  Bills: `
    recharge, top up, topup, phone bill, mobile bill, postpaid, prepaid, current bill, current charges, electricity, electricity bill, power bill, eb bill,
    light bill, water bill, gas, gas cylinder, cylinder, lpg, gas bill, wifi, wi fi, wifi bill, internet, broadband, data pack, net pack, net balance, dth,
    dish tv, cable bill, cable tv, tv recharge, emi, loan, gold loan, credit card bill, icloud, google one, chatgpt, domain, hosting, newspaper, news paper,
    paper bill, sim, sim card, landline, jio fiber, jiofiber, airtel black, act broadband, bescom, tangedco, tneb, tsspdcl, apspdcl, bses, indane, hp gas,
    bharat gas, hp gas booking, gas booking, piped gas, png bill, igl, tata play, sun direct, d2h, google storage, github, copilot, claude, adobe, photoshop,
    canva, canva pro, figma, linkedin premium, truecaller, truecaller gold, office 365, microsoft 365, antivirus, vpn, midjourney, openai, web hosting,
    server bill, aws, credit card payment, credit card due, card bill, cc bill, phone emi, bike emi, car emi, personal loan, loan emi, bajaj emi, simpl,
    lazypay, pay later, mobile data, international roaming, roaming pack, caller tune, municipal water, sewage bill, property bill,
    dropbox, grammarly, excitel, hathway, airfiber`,

  'Friends & Family': `
    pocket money, hand loan, lent, udhaar, shagun, flatmate, ammamma, nanamma, thatha, tatha, thathayya, tatayya, chittappa, chithappa, chitti, periyappa,
    pedda nanna, babai, pinni, mami, atha, attha, bava, vadina, maridi, bhabhi, bhaiya, bhayya, bhai, didi, chacha, chachi, mausi, bua, nani, dadi, nephew,
    niece, in laws, father in law, mother in law, brother in law, sister in law, girlfriend, boyfriend, fiance, fiancee, hubby, wifey, neighbour, neighbor,
    colleague, eidi, returned to, gave to, sent to, sent home, money to home, for home, birthday gift money, wedding gift money, blessing money, chit fund,
    athamma, atthamma, mamayya, bestie, loan to friend`,

  Health: `
    medicine, medicines, meds, mandulu, davai, dawai, tablet, capsule, syrup, tonic, injection, vaccine, vaccination, doctor, consultation, hospital, clinic,
    checkup, check up, blood test, sugar test, scan, x ray, xray, mri, ultrasound, ecg, dentist, dental, tooth, root canal, brace, eye test, eye drop,
    contact lens, bandage, band aid, first aid, ointment, crocin, dolo, paracetamol, ors, vitamin, multivitamin, supplement, protein, whey, creatine, gym,
    fitness, yoga, zumba, physio, physiotherapy, therapy, thermometer, inhaler, mask, sanitizer, sanitiser, pharmacy, ayurveda, homeopathy, homeo, surgery,
    operation, ambulance, vet, azithromycin, amoxicillin, antibiotic, painkiller, pain killer, pain relief, pan d, pantop, combiflam, saridon, disprin,
    aspirin, ibuprofen, vicks, volini, moov, iodex, zandu balm, amrutanjan, eno, gelusil, digene, pudin hara, strepsils, cough drop, cough syrup, cold tablet,
    fever tablet, betadine, dettol, savlon, cotton roll, cetirizine, allegra, insulin, glucometer, glucometer strip, test strip, bp machine, bp monitor,
    oximeter, nebulizer, nebuliser, hot water bag, ice pack, heating pad, knee cap, knee support, wrist band support, crutch, wheelchair, walking stick,
    hearing aid, dermatologist, skin doctor, gynec, gynecologist, gynaecologist, ortho, orthopedic, paediatrician, pediatrician, cardiologist, neurologist,
    ent, eye doctor, eye checkup, physician, counselling, counseling, counsellor, psychiatrist, psychologist, therapist, covid test, thyroid test, lipid test,
    urine test, sugar check, biopsy, dialysis, chemo, radiology, sonography, scanning, lab test, diagnostics, delivery hospital, nurse, stitches removal,
    dental cleaning, teeth cleaning, tooth filling, denture, aligner, invisalign, crossfit, pilates, cult fit, cultfit, gym membership, personal trainer,
    protein powder, protien powder, mass gainer, bcaa, omega 3, fish oil, calcium, vitamin c, vitamin d, folic acid, chyawanprash, ashwagandha, triphala,
    kashayam, contraceptive, i pill, pregnancy test, pregnancy kit, dolo 650, apollo pharmacy, medplus, pharmeasy, netmeds, tata 1mg, 1mg, practo,
    metformin, zincovit, shelcal, liv 52, urologist, endoscopy, stent, acupuncture`,

  Entertainment: `
    movie, movie ticket, cinema, film, theatre, theater, netflix, amazon prime, prime video, hotstar, spotify, youtube, youtube premium, apple music, game,
    gaming, pubg, bgmi, free fire, concert, cricket, ipl, turf, box cricket, swimming, swimming pool, bowling, snooker, billiards, carrom, club, pub, picnic,
    outing, zoo, museum, amusement park, water park, exhibition, circus, boating, boat ride, trek, trekking, camping, karaoke, standup, comedy show, lottery,
    date night, go karting, event ticket, match ticket, badminton court, badminton, tennis court, football turf, cricket turf, cricket match, box office, pvr,
    inox, imax, cinepolis, multiplex, bookmyshow, book my show, wonderla, ramoji film city, imagicaa, essel world, theme park, fun city, aquarium, planetarium,
    science centre, escape room, mystery room, paintball, laser tag, trampoline, trampoline park, ice skating, skating, roller coaster, giant wheel,
    ferris wheel, arcade, bumper cars, vr game, steam wallet, playstation plus, ps plus, xbox game pass, game pass, valorant, valorant points, minecraft,
    roblox, robux, fortnite, gta, fifa, bgmi uc, clash of clans, candy crush, ludo, rummy, poker, dream11, my11circle, casino, betting, sonyliv, sony liv,
    zee5, sun nxt, jiocinema, jiohotstar, crunchyroll, discord nitro, gaana, jiosaavn, wynk, audible, kindle unlimited, prime membership,
    amazon prime membership, dj, dj night, garba, garba pass, dandiya, festival pass, music show, live show, play ticket, art show, book fair, mela, jatara,
    disco, night club, lounge bar, pool table, pool game, table tennis, sports day, new year party, birthday party, house party, bachelor party,
    farewell party, kitty party, dj party, painting workshop,
    disney plus, hulu, open mic, puppet show, pedal boat`,

  'Housing & Rent': `
    rent, hostel, pg, maintenance, maid, househelp, house help, servant, cook salary, watchman, sweeper, cleaning, plumber, plumbing, electrician, carpenter,
    painter, house painting, mason, ac repair, ac service, fridge repair, washing machine repair, tap repair, pest control, garbage, water tanker, borewell,
    home loan, house loan, house tax, property tax, packers and movers, house shifting, room shifting, gardener, house owner, locksmith, landlord, kiraya, addhe,
    inti adde, inti addhe, house rent, room rent, flat rent, shop rent, office rent, society, society charge, society maintenance, apartment maintenance,
    association fee, brokerage, token advance, rent advance, rental advance, security deposit, kaam wali, kaam wali bai, kaamwali, pani manishi, panimanishi,
    dish washing maid, babysitter, baby sitter, nanny, ayah, caretaker, security guard, geyser fitting, geyser repair, geyser service, fan fitting, ac fitting,
    ac installation, ac gas, ac gas filling, tv installation, tv repair, tv mounting, door repair, door lock repair, lock repair, window repair, key maker,
    wall repair, wall painting, whitewash, waterproofing, leak repair, pipe repair, pipe leak, sink repair, bathroom cleaning, sofa cleaning, home cleaning,
    house cleaning, deep cleaning, kitchen cleaning, tank cleaning, septic tank, drainage, chimney service, chimney cleaning, ro service, ro filter,
    water purifier service, purifier service, mixer repair, cooker repair, stove repair, stove service, wiring, electric work, plumbing work, carpenter work,
    false ceiling, modular kitchen, tiles work, mason work, coolie, urban company, urbanclap, packers, lift maintenance, generator charge, gas pipe fitting,
    newspaper boy tip, paying guest, hostel fee, hostel rent, mess and room`,

  Education: `
    school fee, college fee, exam fee, exam, tuition, coaching, course, book, textbook, text book, notebook, note book, notepad, pen, pencil, eraser,
    sharpener, geometry box, crayon, sketch pen, marker, highlighter, stapler, a4 paper, a4 sheet, xerox, photocopy, print, printout, print out, printing,
    lamination, binding, lab coat, uniform, stationery, stationary, admission, calculator, library, test series, mock test, syllabus, udemy, coursera, byjus,
    unacademy, vedantu, physics wallah, skillshare, duolingo, neet, neet coaching, jee, eamcet, gate exam, upsc, ielts, toefl, gre, gmat, cat coaching,
    bank coaching, spoken english, english class, hindi class, abacus, vedic maths, maths tuition, science tuition, kumon, music class, dance class,
    drawing class, painting class, guitar class, piano class, keyboard class, karate, karate class, yoga teacher training, computer class, typing class,
    coding class, seminar, webinar, certification, certificate course, bootcamp, convocation, hall ticket, exam form, application form, admission fee,
    term fee, semester fee, bus fee school, tuition fee, school donation, playschool, play school, day care, daycare, creche, kindergarten, drawing sheet,
    drawing book, chart paper, graph paper, graph book, record book, lab record, lab manual, exam pad, whiteboard, white board, blackboard, chalk, paint box,
    water colour, watercolor, poster colour, paint brush, colour pencil, color pencil, glue stick, fevicol, cello tape, sticky note, post it, diary,
    punching machine, paper clip, stapler pin, novel, comic, story book, storybook, guide book, question bank, question paper, project work, thesis,
    thesis binding, spiral binding, colour print, color print, scan copy, photostat, marksheet, alumni fee, college bus,
    record sheet, bond paper, ruled paper, encyclopedia, khan academy`,

  'Travel & Stays': `
    flight, flight ticket, air ticket, hotel room, room booking, lodge, resort, homestay, home stay, guest house, trip, tour, vacation, holiday, visa,
    passport, sightseeing, darshan ticket, tirupati darshan, temple darshan, oyo, airbnb, treebo, fabhotel, fab hotel, zostel, hostel bed, dormitory, dorm, goibibo, makemytrip, cleartrip, ixigo,
    indigo, air india, vistara, spicejet, goa, ooty, munnar, kerala, manali, shimla, kashmir, ladakh, coorg, araku, vizag trip, pondicherry, kodaikanal,
    darjeeling, rishikesh, varanasi, kashi, srisailam, tirupati, tirumala, shirdi, sabarimala, tour package, package tour, holiday package, honeymoon,
    airport lounge, extra baggage, excess baggage, seat selection, web check in, houseboat, camp stay, camping stay, tent stay, safari, scuba, scuba diving,
    parasailing, paragliding, rafting, bungee, entry ticket fort, tour guide, tourist guide, forex, forex card, esim, travel sim, visa fee, passport renewal,
    passport fee, tatkal passport, cruise`,

  Insurance: `
    insurance, lic, health insurance, car insurance, bike insurance, vehicle insurance, term insurance, life insurance, travel insurance, phone insurance,
    insurance premium, policy, star health, star health premium, mediclaim, medi claim, policybazaar, jeevan anand, acko, digit insurance, hdfc ergo,
    icici lombard, bike policy, bike policy renewal, car policy, health policy, family floater, term plan, ulip`,

  'Personal Care': `
    haircut, hair cut, hair cutting, barber, salon, saloon, parlour, parlor, beauty parlour, beauty parlor, facial, waxing, threading, eyebrow, manicure,
    pedicure, massage, spa, hair spa, hair colour, hair color, hair dye, henna, mehndi, mehendi, beard, shave, shaving, trimmer, razor, shaving cream, shampoo,
    conditioner, hair oil, hair gel, hair wax, serum, soap, body wash, shower gel, face wash, facewash, face cream, face pack, moisturizer, moisturiser,
    lotion, vaseline, sunscreen, talcum powder, deodorant, deo, perfume, scent, attar, body spray, toothpaste, tooth paste, toothbrush, tooth brush, mouthwash,
    colgate, makeup, make up, cosmetic, lipstick, lip balm, kajal, eyeliner, nail polish, nail cutter, hair clip, hair band, sanitary pad, whisper, stayfree,
    cotton bud, wipe, handwash, hand wash, laundry, ironing, dry cleaning, dry clean, dhobi, tattoo, piercing, condom, nailpolish, nail paint, nail art,
    nail extension, nail remover, nail file, bleach, face bleach, hair bleach, head massage, body massage, foot massage, hair straightening, hair straightener,
    hair dryer, hairdryer, hair curler, curling iron, keratin, hair smoothening, smoothening, rebonding, hair treatment, dandruff shampoo, hair serum,
    hair mask, hair fall, hair pin, hairband, scrunchie, rubber band, bindi, sindoor, mascara, concealer, highlighter makeup, eyeshadow, eye shadow, lip gloss,
    lip liner, eye liner, aloe vera gel, aloe vera, rose water, multani mitti, body lotion, body butter, body scrub, face scrub, face mask, sheet mask,
    face serum, vitamin c serum, night cream, cold cream, sun cream, spf, anti ageing cream, fairness cream, gillette, nivea, dove, lux, dettol soap,
    himalaya facewash, ponds, lakme, mamaearth, biotique, garnier, sensodyne, pepsodent, closeup, dabur red, listerine, tongue cleaner, floss, dental floss,
    electric toothbrush, shaving foam, shaving gel, after shave, aftershave, beard oil, beard trim, tampon, menstrual cup, panty liner, sofy, istri, isthri,
    iron clothes, clothes ironing, steam iron clothes, washerman, chakali, laundry bag service, bathing soap, bath soap, bath salt, loofah, cotton pad,
    tweezer, hand cream, foot cream, crack cream, talc, ponds powder, itra, deodrant, durex, manforce,
    ironing clothes, clothes iron, epilator, retinol, micellar water, sheet masks`,

  'Bank Fees & Charges': `
    bank charge, atm charge, sms charge, late fee, penalty, processing fee, annual charge, bank fee, interest, overdraft, locker charge, locker rent,
    card annual fee, annual fee, card fee, debit card fee, debit card charge, credit card fee, joining fee, cheque bounce, cheque book, bounce charge,
    forex markup, minimum balance, minimum balance charge, demat, demat charge, brokerage charge, neft charge, imps charge, rtgs charge, upi charge, dd charge,
    demand draft, account charge, loan processing, foreclosure charge, late payment fee, gst charge, convenience fee, platform fee, bank interest`,

  // Known, and none of the kinds above fits.
  Other: `
    cigarette, smoke, beedi, bidi, gutka, gutkha, tobacco, pan masala, vape, donation, charity, temple, hundi, church, mosque, challan, traffic fine, tax,
    courier, speed post, stamp paper, notary, pan card, aadhaar, aadhar, tailor, stitching, alteration, dog food, cat food, pet food, sip, mutual fund, stocks,
    crypto, savings, zakat, chanda, chandha, vinayaka chavithi chanda, ganesh chanda, beggar, begger, alms, dakshina, pujari, pandit, purohit, income tax, tds,
    gst, professional tax, passport photo, passport size photo, photo studio, photo print, affidavit, lawyer, advocate, court fee, rent agreement, franking,
    voter id, birth certificate, income certificate, gold sip, share market, zerodha, groww, upstox, fd, fixed deposit, rd, recurring deposit, ppf, nps,
    bitcoin, cat litter, pedigree, whiskas, dog treat, dog leash, pet shop, pet grooming, bird food, fish food, courier charge, post office, delivery charge,
    delivery fee, misc, miscellaneous, cash withdrawal, atm, atm withdrawal, lost money, police fine, blouse stitching, pant alteration, darji, zip repair,
    shoe repair, cobbler, bag repair, watch repair, watch battery, washroom, public toilet`,
};

/** Only a hint: "rice bag" is rice, "bag" alone is a bag, and with words nobody knows ("theory test slot") the AI is asked first. */
export const looseWords: Lists = {
  Food: `
    veg, non veg, nonveg, water, bar, parcel food, starters, mess, mint, ham, jelly, toast, steak`,
  Groceries: `
    seed, date, ice, monthly item, olive, liver, comfort, wick, wiper`,
  Transport: `
    ticket, bike, car, scooter, scooty, ride, driver, vehicle, pass, servicing, lift, bounce, horn, indicator, valet, transport, air filter`,
  Shopping: `
    shopping, bag, box, bottle, cup, glass, mug, plate, spoon, pan, pot, jar, container, cover, light, switch, key, chain, top, iron, tool, online order, wire,
    stand, machine, accessory, maker, controller, tab, cabinet, drill, hook, shelf, walker, plug, socket, tie, vest, cradle, trolley, plants, usb, ups,
    projector, repair`,
  Bills: `
    bill, data, net, current, subscription, cable connection, zoom, cursor, gemini, magazine, notion`,
  'Friends & Family': `
    amma, mom, mummy, mother, dad, daddy, papa, nanna, father, brother, anna, akka, sister, chelli, thammudu, wife, husband, son, daughter, kid, friend,
    grandma, grandpa, uncle, aunty, aunt, cousin, family, relative, roommate, room mate, wedding, marriage, function, split, borrowed, beta, nana, mama, dada,
    babe`,
  Health: `
    test, health, medical, crown, dressing, balm, cult, retainer, thyroid, zinc, iron tablet, nursing, sanitary`,
  Entertainment: `
    party, show, event, match, court, fun, prime, steam, fair, drama, pottery, bet, chess, uc, aha`,
  'Housing & Rent': `
    house, room, flat, advance, deposit, home, cook, owner, adde, broker, interior, movers, shifting, labour, pipe, tap, leakage, bai`,
  Education: `
    fee, class, school, college, paper, file, folder, scale, record, project, sheet, chart, compass, ruler, slate, planner, calendar, workshop, glue,
    nursery school, pw, ssc, transcript`,
  'Travel & Stays': `
    stay, booking, travel, package, yatra, lounge, baggage, travels, akasa`,
  Insurance: `
    premium`,
  'Personal Care': `
    cream, powder, brush, paste, blade, pad, cutting, washing, hair, skin, face, nail, foundation, primer, blush, compact powder, pedi, comb, close up`,
  'Bank Fees & Charges': `
    charge, bank, locker, late payment`,
  Other: `
    registration, agreement, parcel, tip, tips, stuff, random, cash, lost, stolen, toilet, priest, fine, stock`,
};
