// Every on-screen word of the career / ride-app part of the game, English and Tagalog (Rod 28 Dec 20:17: English AND Tagalog, from here on).
// STRINGS.en is complete. STRINGS.tl holds only what is certain; anything 'TODO-JEN' falls back to English until Rod's Tagalog speaker
// (Jen) supplies and checks the phrase. Every Tagalog line still carries a `// jen?` comment = not yet checked by Jen; delete the comment when she has OK'd it. {name} style words are filled in by t(key, { name: ... }).
// Voice hook: a short spoken clip per line may live at audio/<lang>/<key>.mp3 (optional; none exist yet - see voiceUrl()).
export const STRINGS = {
  en: {
    nav_left: 'LEFT', nav_right: 'RIGHT', nav_uturn: 'U-TURN', nav_straight: 'STRAIGHT ON', nav_arrive: 'ARRIVE', nav_then: 'then {dir} onto {street}', nav_then_nost: 'then {dir}', nav_togo: '{d} to go', nav_nostreet: 'the road ahead',
    nav_k_pick: 'PICK-UP', nav_k_drop: 'DROP-OFF', nav_k_garage: 'GARAGE', nav_k_race: 'RACE START', nav_k_other: 'DESTINATION',
    nav_w_left: 'left', nav_w_right: 'right', say_in: 'In {n} metres, turn {dir} onto {street}', say_in_nost: 'In {n} metres, turn {dir}', say_turn: 'Turn {dir}', say_uturn_in: 'In {n} metres, make a U-turn', say_uturn: 'Make a U-turn', say_arrive: 'You have arrived',
    sign_clearance: 'CLEARANCE', sign_exit: 'EXIT', sign_underpass: 'UNDERPASS', sign_pedestrian: 'PEDESTRIAN', sign_passage: 'PASSAGE', sign_walkway: 'WALKWAY', sign_footbridge: 'FOOTBRIDGE', sign_headroom: 'HEADROOM',
    menu_race_route: 'ROUTE: RACE START',
    menu_voice: 'VOICE', menu_vol: 'VOLUME', vol_master: 'MASTER', vol_fx: 'ENGINE + EFFECTS', vol_voice: 'VOICE',
    app: 'Pasada Pro', looking: 'Looking for riders...', ride_request: 'Ride request', accept: 'ACCEPT', skip: 'SKIP', cancel: 'CANCEL',
    pickup: 'Pick-up', dropoff: 'Drop-off', fare: 'Fare', people_one: '{n} passenger', people_many: '{n} passengers',
    go_pickup: 'Go to {name}', go_dropoff: 'Take them to {place}', pick_wait: 'Stop next to {name}', on_board: 'On board',
    km: 'km', m: 'm', turn_left: 'Turn left', turn_right: 'Turn right', straight: 'Straight on', arrive: 'You have arrived',
    fare_paid: 'Fare paid', group_fare: 'Group fare: {n} riders', credits: 'cr', tip_fast: 'Fast trip bonus', tip_bumps: 'Bumps cost you', thanks: 'Salamat po!',
    cancelled: 'Ride cancelled', missed: 'Request expired', phone_big: 'tap to enlarge', no_route: 'No road route',
    vehicles: 'VEHICLES', buy: 'BUY', owned: 'OWNED', drive: 'DRIVE', driving: 'DRIVING', soon: 'COMING SOON', locked_cost: '{n} cr',
    not_enough: 'Not enough credits', bought: '{name} bought', switched: 'Now driving the {name}', seats: '{n} seats',
    menu_free: 'FREE DRIVE', menu_career: 'CAREER', menu_arrows: 'ARROWS', menu_lang: 'ENGLISH', free_on: 'Free drive: everything unlocked', career_on: 'Career: start in the tricycle',
    garage_title: 'GARAGE', cr_short: 'CREDITS', overload: 'Overloaded! Hold on...',
    goal_for: 'Goal {name}', in_garage: 'It is in your garage', wallet_now: 'Wallet: {n} cr',
    menu_wika: 'LANGUAGE: ENGLISH',
    menu_haptics: 'VIBRATION',
    on: 'ON',
    off: 'OFF',
    menu_full: 'FULL SCREEN',
    fs_exit_menu: 'EXIT FULL SCREEN',
    fs_enter: 'Full screen',
    fs_leave: 'Leave full screen',
    fs_msg: 'For full screen: open in Chrome/Safari and Add to Home Screen',
    menu_copy: 'COPY',
    menu_about_osm: 'Map data (c) OpenStreetMap contributors, ODbL - openstreetmap.org/copyright', menu_about_more: 'Terrain: Terrain Tiles (SRTM, USGS). 3D: three.js (MIT). Facade pictures and models made for this game.',
    copied: 'COPIED',
    copy_failed: 'COPY FAILED',
    tow_broke: 'BROKEN DOWN!', tow_call: 'CALL A TOW TRUCK - {n} cr', tow_sub_ok: 'Tow {fee} + repair {rep}. You come back fully repaired.', tow_sub_owed: 'You pay {pay} cr now - {owed} cr owed to the garage (half of each fare until paid)',
    tow_coming: 'TOW TRUCK ON THE WAY', tow_name: 'Salba Tow', tow_why: 'Tow + repair', tow_done: 'Fully repaired - drive out!', tow_warn: 'GET TO A GARAGE - damage is high', tow_owed: 'Owed to garage: {n} cr', tow_cut: 'garage took its half',
    auto_noroad: 'No road from here - taking you to the garage',
    auto_go: 'GO TO GARAGE', auto_cancel: 'CANCEL', auto_driving: 'Driving to garage...', auto_tap: 'tap to cancel', auto_limp: 'Limping to the garage...', auto_none: 'No garage found',
    save_warn: 'Progress is not being saved', unstick: 'UNSTICK', unstick_wait: 'UNSTICK again in {n} s', unstick_done: 'Back on the road', unstick_offer: 'STUCK? TAP', save_copy: 'COPY MY SAVE', save_paste: 'PASTE A SAVE', save_copied: 'Save copied', save_copy_failed: 'Copy failed - select the text and copy it', save_prompt: 'Paste your saved text here', save_loaded: 'Save loaded', save_bad: 'That is not a save from this game',
    menu_map: 'MAP',
    start_sub: 'BGC, all 24 hours. Tap to play.',
    start_play: 'PLAY',
    swap_title: 'Swap controls left/right',
    turn_hint: 'Turn your phone sideways for the wide view',
    ui_exit: 'EXIT',
    ui_race: 'RACE',
    ui_restart: 'RESTART',
    ui_boost: 'BOOST',
    ui_go: 'GO!',
    ui_gas: 'GAS',
    ui_brake: 'BRAKE',
    ui_walk: 'WALK',
    ui_back: 'BACK',
    ui_enter: 'ENTER',
    ui_damage: 'DAMAGE',
    ui_horn: 'HORN',
    kmh: 'km/h',
    snd: 'SOUND',
    snd_muted: 'MUTED',
    best_none: 'BEST --',
    best_time: 'BEST {t}',
    race_startfinish: 'START / FINISH',
    race_sponsor_line: "THIS WEEK'S RACES ARE SPONSORED BY",
    race_newbest_lap: 'NEW BEST LAP',
    race_finished: 'RACE FINISHED',
    race_new_best: 'NEW BEST {t}',
    race_finish: 'FINISH {t}',
    race_finish_word: 'FINISH',
    why_clean: 'CLEAN DRIVING',
    why_fare: 'FARE',
    stop_n: 'STOP {n}',
    passenger_aboard: 'PASSENGER ABOARD',
    to_place: 'to {place}',
    no_item: 'No such item',
    already_fitted: 'Already fitted',
    fitted: '{name} fitted',
    map_dest: 'Destination {d} by road',
    map_tap: 'Tap the map to set a destination',
    g_trike: 'Tricycle paint',
    g_livery: 'Livery',
    g_body: 'Body colour',
    g_roof: 'Roof sign',
    g_deco: 'Decoration',
    g_horn: 'Horn (tap to hear)',
    g_glow: 'Underglow',
    g_original: 'ORIGINAL',
    g_lights: 'STRING LIGHTS',
    g_flags: 'TASSELS + FLAGS',
    ws_repair: 'REPAIR',
    ws_upgrades: 'UPGRADES',
    ws_times: 'TIMES',
    ws_broke: 'Not enough credits - use the free patch-up',
    ws_mechanic: 'MECHANIC AT WORK',
    ws_patching: 'PATCHING UP',
    ws_repaired: 'REPAIRED',
    ws_patched: 'PATCHED UP TO {n}%',
    ws_price: 'Repair price: {n} credits per 1% of damage.',
    ws_nothing: 'Nothing to fix - she is running sweet.',
    ws_full: 'FULL REPAIR',
    ws_full_sub: 'Back to 0% damage in {n} s',
    ws_short: 'You are {n} credits short',
    ws_afford: 'All you can afford right now',
    ws_afford_btn: 'REPAIR WHAT I CAN AFFORD', ws_afford_sub: 'Fixes {n}% of the damage with all your credits',
    menu_gfx_high: 'GRAPHICS: HIGH', menu_gfx_phone: 'GRAPHICS: PHONE', menu_gfx_wait: 'RELOADING...',
    menu_again: 'START AGAIN', menu_again_sure: 'TAP AGAIN: WIPE SAVE',
    ws_patch: 'FREE PATCH-UP to {n}%',
    ws_patch_sub: 'Slow ({s} s) and free - you are never stuck',
    ws_can_afford: 'You can afford the full repair',
    ws_drive_out: 'Drive out when you are done. Earn credits by racing, carrying passengers from stop to stop and driving clean.',
    ws_fitted: 'FITTED',
    ws_paint_note: 'Paint, roof signs and string lights are in the GARAGE button in the menu.',
    ws_circuit: 'FAST LANE CIRCUIT - your best laps on this phone',
    ws_nolaps: 'No laps yet. Tap RACE in the menu.',
    sign_repair_bay: 'REPAIR BAY', sign_stop: 'STOP',
    shop_engine: 'TUNED ENGINE',
    shop_engine_b: 'Quicker off the line, higher top speed',
    shop_brakes: 'SPORT BRAKES',
    shop_brakes_b: 'Stops in a shorter distance',
    shop_tyres: 'GRIP TYRES',
    shop_tyres_b: 'Sharper steering, less drag off the road',
    shop_horns: 'HORN SET',
    shop_horns_b: 'Unlocks AIR HORN and ICE-CREAM CART',
    shop_underglow: 'UNDER-GLOW',
    shop_underglow_b: 'Neon lights under the jeepney',
    shop_sound: 'SOUND SYSTEM',
    shop_sound_b: 'Louder engine, horn and street',
    veh_tricycle_n: 'Where everyone starts. Small, nippy, tight turns.',
    veh_jeepney_n: 'Faster, bigger, more passengers. Earn it from ride requests.',
    veh_tuner_n: 'Low, wide, big wing, under-glow. Coming soon.',
    veh_pooch_aso_n: 'Luxury SUV. Coming soon.',
    veh_fenani_kuneho_n: 'Luxury saloon. Coming soon.',
    veh_rolls_rice_n: 'The limo. Coming soon.',

  },
  tl: {
    nav_left: 'KALIWA', nav_right: 'KANAN', nav_uturn: 'BALIK', nav_straight: 'DIRETSO', nav_arrive: 'NANDITO NA', nav_then: 'tapos {dir} sa {street}', nav_then_nost: 'tapos {dir}', nav_togo: '{d} pa', nav_nostreet: 'ang daan sa unahan',   // jen?
    nav_k_pick: 'SUNDUIN', nav_k_drop: 'IHATID', nav_k_garage: 'GARAHE', nav_k_race: 'SIMULA NG KARERA', nav_k_other: 'PUPUNTAHAN',   // jen?
    nav_w_left: 'kaliwa', nav_w_right: 'kanan', say_in: 'Sa {n} metro, lumiko sa {dir} papuntang {street}', say_in_nost: 'Sa {n} metro, lumiko sa {dir}', say_turn: 'Lumiko sa {dir}', say_uturn_in: 'Sa {n} metro, bumalik ka', say_uturn: 'Bumalik ka', say_arrive: 'Nandito na kayo',   // jen?
    menu_race_route: 'DAAN: SIMULA NG KARERA',   // jen?
    menu_voice: 'BOSES', menu_vol: 'LAKAS NG TUNOG', vol_master: 'PANGKALAHATAN', vol_fx: 'MAKINA + EPEKTO', vol_voice: 'BOSES',   // jen?
    app: 'Pasada Pro', looking: 'Naghahanap ng pasahero...', ride_request: 'Hiling na sakay', accept: 'TANGGAPIN', skip: 'LAKTAWAN', cancel: 'KANSELAHIN',   // jen? (every Tagalog word in this line is unchecked)
    pickup: 'Sundo', dropoff: 'Baba', fare: 'Pamasahe', people_one: '{n} pasahero', people_many: '{n} pasahero',   // jen? (every Tagalog word in this line is unchecked)
    go_pickup: 'Pumunta kay {name}', go_dropoff: 'Ihatid sila sa {place}', pick_wait: 'Huminto sa tabi ni {name}', on_board: 'Sakay na',   // jen? (every Tagalog word in this line is unchecked)
    km: 'km', m: 'm', turn_left: 'Kaliwa', turn_right: 'Kanan', straight: 'Diretso', arrive: 'Nandito na kayo',   // jen? (every Tagalog word in this line is unchecked)
    fare_paid: 'Bayad na ang pamasahe', group_fare: 'Pamasahe ng grupo: {n} sakay',   // jen?
     credits: 'cr', tip_fast: 'Bonus sa bilis', tip_bumps: 'Bawas sa mga bangga', thanks: 'Salamat po!',   // jen? (every Tagalog word in this line is unchecked)
    cancelled: 'Kinansela ang sakay', missed: 'Lumipas ang hiling', phone_big: 'pindutin para lakihan', no_route: 'Walang daan',   // jen? (every Tagalog word in this line is unchecked)
    vehicles: 'MGA SASAKYAN', buy: 'BILHIN', owned: 'PAG-AARI', drive: 'MANEHUHIN', driving: 'NAGMAMANEHO', soon: 'MALAPIT NA', locked_cost: '{n} cr',   // jen? (every Tagalog word in this line is unchecked)
    not_enough: 'Kulang ang credits', bought: 'Nabili ang {name}', switched: 'Ngayon ay {name} ang minamaneho', seats: '{n} upuan',   // jen? (every Tagalog word in this line is unchecked)
    menu_free: 'LIBRE', menu_career: 'TRABAHO', menu_arrows: 'ARROW', menu_lang: 'TAGALOG', free_on: 'Libreng maneho: lahat bukas', career_on: 'Trabaho: magsimula sa traysikel',   // jen? (every Tagalog word in this line is unchecked)
    garage_title: 'GARAHE', cr_short: 'CREDITS', overload: 'Sobra ang sakay! Kapit lang...',   // jen? (every Tagalog word in this line is unchecked)
    goal_for: 'Layunin: {name}', in_garage: 'Nasa garahe mo na', wallet_now: 'Pitaka: {n} cr',   // jen? (every Tagalog word in this line is unchecked)
    menu_wika: 'WIKA: TAGALOG',   // jen?
    menu_haptics: 'PANGINIG',   // jen?
    on: 'BUKAS',   // jen?
    off: 'SARADO',   // jen?
    menu_full: 'BUONG SCREEN',   // jen?
    fs_exit_menu: 'LABAS SA SCREEN',   // jen?
    fs_enter: 'Buong screen',   // jen?
    fs_leave: 'Labas sa buong screen',   // jen?
    fs_msg: 'Para sa buong screen: buksan sa Chrome/Safari at i-Add to Home Screen',   // jen?
    menu_copy: 'KOPYAHIN',   // jen?
    menu_about_osm: 'Map data (c) OpenStreetMap contributors, ODbL - openstreetmap.org/copyright', menu_about_more: 'Terrain: Terrain Tiles (SRTM, USGS). 3D: three.js (MIT). Facade pictures and models made for this game.',   // jen? (credits: names and licence names stay in English)
    copied: 'NAKOPYA',   // jen?
    copy_failed: 'HINDI NAKOPYA',   // jen?
    tow_broke: 'SIRA ANG SASAKYAN!', tow_call: 'TUMAWAG NG TOW TRUCK - {n} cr', tow_sub_ok: 'Hila {fee} + ayos {rep}. Babalik kang ayos na ayos.', tow_sub_owed: 'Magbabayad ka ng {pay} cr ngayon - {owed} cr ang utang sa garahe (kalahati ng bawat pamasahe)',   // jen?
    tow_coming: 'PAPUNTA NA ANG TOW TRUCK', tow_name: 'Salba Tow', tow_why: 'Hila + ayos', tow_done: 'Ayos na ayos na - umalis ka na!', tow_warn: 'PUMUNTA SA GARAHE - mataas ang pinsala', tow_owed: 'Utang sa garahe: {n} cr', tow_cut: 'kinuha ng garahe ang kalahati',   // jen?
    auto_noroad: 'Walang daan mula rito - dadalhin ka sa garahe',   // jen?
    auto_go: 'TODO-JEN', auto_cancel: 'TODO-JEN', auto_driving: 'TODO-JEN', auto_tap: 'TODO-JEN', auto_limp: 'TODO-JEN', auto_none: 'TODO-JEN',
    sign_clearance: 'TODO-JEN', sign_exit: 'TODO-JEN', sign_underpass: 'TODO-JEN', sign_pedestrian: 'TODO-JEN', sign_passage: 'TODO-JEN', sign_walkway: 'TODO-JEN', sign_footbridge: 'TULAY', sign_headroom: 'TODO-JEN',
    save_warn: 'TODO-JEN', unstick: 'TODO-JEN', unstick_wait: 'TODO-JEN', unstick_done: 'TODO-JEN', unstick_offer: 'TODO-JEN', save_copy: 'TODO-JEN', save_paste: 'TODO-JEN', save_copied: 'TODO-JEN', save_copy_failed: 'TODO-JEN', save_prompt: 'TODO-JEN', save_loaded: 'TODO-JEN', save_bad: 'TODO-JEN',
    menu_map: 'MAPA',   // jen?
    start_sub: 'BGC, buong 24 oras. Pindutin para maglaro.',   // jen?
    start_play: 'LARO',   // jen?
    swap_title: 'Palitan ang kontrol kaliwa/kanan',   // jen?
    turn_hint: 'Ihilig ang phone para sa malawak na tanaw',   // jen?
    ui_exit: 'LABAS',   // jen?
    ui_race: 'KARERA',   // jen?
    ui_restart: 'ULITIN',   // jen?
    ui_boost: 'BOOST',   // jen?
    ui_go: 'SIGE!',   // jen?
    ui_gas: 'GAS',   // jen?
    ui_brake: 'PRENO',   // jen?
    ui_walk: 'LAKAD',   // jen?
    ui_back: 'ATRAS',   // jen?
    ui_enter: 'SAKAY',   // jen?
    ui_damage: 'PINSALA',   // jen?
    ui_horn: 'BUSINA',   // jen?
    kmh: 'km/h',   // jen?
    snd: 'TUNOG',   // jen?
    snd_muted: 'PATAY',   // jen?
    best_none: 'PINAKAMABILIS --',   // jen?
    best_time: 'PINAKAMABILIS {t}',   // jen?
    race_startfinish: 'SIMULA / TAPOS',   // jen?
    race_sponsor_line: 'ANG MGA KARERA NGAYONG LINGGO AY HANDOG NG',   // jen?
    race_newbest_lap: 'BAGONG REKORD',   // jen?
    race_finished: 'TAPOS ANG KARERA',   // jen?
    race_new_best: 'BAGONG REKORD {t}',   // jen?
    race_finish: 'TAPOS {t}',   // jen?
    race_finish_word: 'TAPOS',   // jen?
    why_clean: 'MALINIS MAGMANEHO',   // jen?
    why_fare: 'PAMASAHE',   // jen?
    stop_n: 'HINTO {n}',   // jen?
    passenger_aboard: 'SAKAY NA ANG PASAHERO',   // jen?
    to_place: 'papunta sa {place}',   // jen?
    no_item: 'Walang ganyang gamit',   // jen?
    already_fitted: 'Nakakabit na',   // jen?
    fitted: 'Nakakabit na ang {name}',   // jen?
    map_dest: 'Destinasyon {d} sa kalsada',   // jen?
    map_tap: 'Pindutin ang mapa para pumili ng destinasyon',   // jen?
    g_trike: 'Pintura ng traysikel',   // jen?
    g_livery: 'Disenyo',   // jen?
    g_body: 'Kulay ng katawan',   // jen?
    g_roof: 'Karatula sa bubong',   // jen?
    g_deco: 'Palamuti',   // jen?
    g_horn: 'Busina (pindutin para marinig)',   // jen?
    g_glow: 'Ilaw sa ilalim',   // jen?
    g_original: 'ORIHINAL',   // jen?
    g_lights: 'PAROL NA ILAW',   // jen?
    g_flags: 'BORLA + WATAWAT',   // jen?
    ws_repair: 'AYOS',   // jen?
    ws_upgrades: 'PAGPAPABUTI',   // jen?
    ws_times: 'ORAS',   // jen?
    ws_broke: 'Kulang ang credits - gamitin ang libreng pansamantalang ayos',   // jen?
    ws_mechanic: 'NAGTATRABAHO ANG MEKANIKO',   // jen?
    ws_patching: 'INAAYOS',   // jen?
    ws_repaired: 'NAAYOS NA',   // jen?
    ws_patched: 'NAAYOS HANGGANG {n}%',   // jen?
    ws_price: 'Presyo ng ayos: {n} credits kada 1% ng pinsala.',   // jen?
    ws_nothing: 'Walang aayusin - ayos na ayos.',   // jen?
    ws_full: 'BUONG AYOS',   // jen?
    ws_full_sub: 'Balik sa 0% pinsala sa {n} s',   // jen?
    ws_short: 'Kulang ka ng {n} credits',   // jen?
    ws_afford: 'Lahat ng kaya mo ngayon',   // jen?
    ws_afford_btn: 'AYUSIN ANG KAYA KO',   // jen?
    ws_afford_sub: 'Aayusin ang {n}% ng pinsala gamit ang lahat ng credits mo',   // jen?
    menu_gfx_high: 'GRAPHICS: HIGH', menu_gfx_phone: 'GRAPHICS: PHONE', menu_gfx_wait: 'NAGLO-LOAD...',   // jen?
    menu_again: 'ULITIN MULA UMPISA',   // jen?
    menu_again_sure: 'PINDUTIN ULIT: BURAHIN',   // jen?
    ws_patch: 'LIBRENG PANSAMANTALANG AYOS hanggang {n}%',   // jen?
    ws_patch_sub: 'Mabagal ({s} s) at libre - hindi ka mapapako',   // jen?
    ws_can_afford: 'Kaya mo ang buong ayos',   // jen?
    ws_drive_out: 'Umalis na kapag tapos. Kumita ng credits sa karera, sa pagsakay ng pasahero at sa malinis na pagmamaneho.',   // jen?
    ws_fitted: 'NAKAKABIT',   // jen?
    ws_paint_note: 'Ang pintura, karatula sa bubong at parol ay nasa GARAHE sa menu.',   // jen?
    ws_circuit: 'FAST LANE CIRCUIT - ang pinakamabilis mong ikot sa phone na ito',   // jen?
    ws_nolaps: 'Wala pang ikot. Pindutin ang KARERA.',   // jen?
    sign_repair_bay: 'AYUSAN', sign_stop: 'HINTO',   // jen?
    shop_engine: 'MAS MALAKAS NA MAKINA',   // jen?
    shop_engine_b: 'Mas mabilis umarangkada, mas mataas ang bilis',   // jen?
    shop_brakes: 'PANG-SPORTS NA PRENO',   // jen?
    shop_brakes_b: 'Mas maikli ang hinto',   // jen?
    shop_tyres: 'MAKAPIT NA GULONG',   // jen?
    shop_tyres_b: 'Mas matalas ang liko, mas kaunting hatak sa labas ng kalsada',   // jen?
    shop_horns: 'SET NG BUSINA',   // jen?
    shop_horns_b: 'Bubukas ang AIR HORN at ICE-CREAM CART',   // jen?
    shop_underglow: 'ILAW SA ILALIM',   // jen?
    shop_underglow_b: 'Neon na ilaw sa ilalim ng dyip',   // jen?
    shop_sound: 'SOUND SYSTEM',   // jen?
    shop_sound_b: 'Mas malakas na makina, busina at kalye',   // jen?
    veh_tricycle_n: 'Dito nagsisimula ang lahat. Maliit, liksi, masikip ang liko.',   // jen?
    veh_jeepney_n: 'Mas mabilis, mas malaki, mas maraming pasahero. Kitain sa mga hiling na sakay.',   // jen?
    veh_tuner_n: 'Mababa, malapad, malaking pakpak, ilaw sa ilalim. Malapit na.',   // jen?
    veh_pooch_aso_n: 'Luxury SUV. Malapit na.',   // jen?
    veh_fenani_kuneho_n: 'Luxury na sedan. Malapit na.',   // jen?
    veh_rolls_rice_n: 'Ang limo. Malapit na.',   // jen?

  },
};
