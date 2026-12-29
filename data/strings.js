// Every on-screen word of the career / ride-app part of the game, English and Tagalog (Rod 28 Dec 20:17: English AND Tagalog, from here on).
// STRINGS.en is complete. STRINGS.tl holds only what is certain; anything 'TODO-JEN' falls back to English until Rod's Tagalog speaker
// (Jen) supplies and checks the phrase. {name} style words are filled in by t(key, { name: ... }).
// Voice hook: a short spoken clip per line may live at audio/<lang>/<key>.mp3 (optional; none exist yet - see voiceUrl()).
export const STRINGS = {
  en: {
    app: 'Sakay!', looking: 'Looking for riders...', ride_request: 'Ride request', accept: 'ACCEPT', skip: 'SKIP', cancel: 'CANCEL',
    pickup: 'Pick-up', dropoff: 'Drop-off', fare: 'Fare', people_one: '{n} passenger', people_many: '{n} passengers',
    go_pickup: 'Go to {name}', go_dropoff: 'Take them to {place}', pick_wait: 'Stop next to {name}', on_board: 'On board',
    km: 'km', m: 'm', turn_left: 'Turn left', turn_right: 'Turn right', straight: 'Straight on', arrive: 'You have arrived',
    fare_paid: 'Fare paid', credits: 'cr', tip_fast: 'Fast trip bonus', tip_bumps: 'Bumps cost you', thanks: 'Salamat po!',
    cancelled: 'Ride cancelled', missed: 'Request expired', phone_big: 'tap to enlarge', no_route: 'No road route',
    vehicles: 'VEHICLES', buy: 'BUY', owned: 'OWNED', drive: 'DRIVE', driving: 'DRIVING', soon: 'COMING SOON', locked_cost: '{n} cr',
    not_enough: 'Not enough credits', bought: '{name} bought', switched: 'Now driving the {name}', seats: '{n} seats',
    menu_free: 'FREE DRIVE', menu_career: 'CAREER', menu_arrows: 'ARROWS', menu_lang: 'ENGLISH', free_on: 'Free drive: everything unlocked', career_on: 'Career: start in the tricycle',
    garage_title: 'GARAGE', cr_short: 'CREDITS', overload: 'Overloaded! Hold on...',
    goal_for: 'Saving for the {name}', in_garage: 'It is in your garage', wallet_now: 'Wallet: {n} cr',
  },
  tl: {
    app: 'Sakay!', looking: 'TODO-JEN', ride_request: 'TODO-JEN', accept: 'TANGGAPIN', skip: 'LAKTAWAN', cancel: 'KANSELAHIN',
    pickup: 'TODO-JEN', dropoff: 'TODO-JEN', fare: 'Pamasahe', people_one: '{n} pasahero', people_many: '{n} pasahero',
    go_pickup: 'TODO-JEN', go_dropoff: 'TODO-JEN', pick_wait: 'TODO-JEN', on_board: 'TODO-JEN',
    km: 'km', m: 'm', turn_left: 'TODO-JEN', turn_right: 'TODO-JEN', straight: 'TODO-JEN', arrive: 'TODO-JEN',
    fare_paid: 'TODO-JEN', credits: 'cr', tip_fast: 'TODO-JEN', tip_bumps: 'TODO-JEN', thanks: 'Salamat po!',
    cancelled: 'TODO-JEN', missed: 'TODO-JEN', phone_big: 'TODO-JEN', no_route: 'TODO-JEN',
    vehicles: 'TODO-JEN', buy: 'TODO-JEN', owned: 'TODO-JEN', drive: 'TODO-JEN', driving: 'TODO-JEN', soon: 'TODO-JEN', locked_cost: '{n} cr',
    not_enough: 'TODO-JEN', bought: 'TODO-JEN', switched: 'TODO-JEN', seats: 'TODO-JEN',
    menu_free: 'TODO-JEN', menu_career: 'TODO-JEN', menu_arrows: 'TODO-JEN', menu_lang: 'TAGALOG', free_on: 'TODO-JEN', career_on: 'TODO-JEN',
    garage_title: 'TODO-JEN', cr_short: 'TODO-JEN', overload: 'TODO-JEN',
    goal_for: 'TODO-JEN', in_garage: 'TODO-JEN', wallet_now: 'TODO-JEN',
  },
};
