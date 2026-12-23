import { parsePlace, placeWhen, type PlaceAsk } from '../src/day/places';

const remind = (title: string, place: string, on: 'enter' | 'leave', more = {}): PlaceAsk => ({ kind: 'remind', title, place, on, ...more });

test.each<[string, PlaceAsk]>([
  ['remind me to buy milk when I leave office', remind('Buy milk', 'office', 'leave')],
  ['Remind me to buy milk when I leave the office.', remind('Buy milk', 'office', 'leave')],
  ['remind me to call Amma when I reach home', remind('Call Amma', 'home', 'enter')],
  ['when I get home remind me to water the plants', remind('Water the plants', 'home', 'enter')],
  ["remind me to take my tablets when I'm at home", remind('Take my tablets', 'home', 'enter')],
  ['when i reach the office, remind me to submit the bill', remind('Submit the bill', 'office', 'enter')],
  ['remind me when I leave work to pick up the parcel', remind('Pick up the parcel', 'office', 'leave')],
  ["don't forget to buy milk when I leave office", remind('Buy milk', 'office', 'leave')],
  ['remember to lock the door before I leave home', remind('Lock the door', 'home', 'leave', { before: true })],
  ['every time I reach the gym remind me to log my weight', remind('Log my weight', 'gym', 'enter', { every: true })],
  ['remind me to take my ID card whenever I leave home', remind('Take my ID card', 'home', 'leave', { every: true })],
  ['remind me to buy fruits when I leave office tomorrow', remind('Buy fruits', 'office', 'leave', { tomorrow: true })],
  ["remind me to return the book when I reach Ravi's house", remind('Return the book', "Ravi's house", 'enter')],
  ['remind me to take the umbrella when I leave', remind('Take the umbrella', '', 'leave')],
  ['remind me to ask for the bill once I get to the hospital', remind('Ask for the bill', 'hospital', 'enter')],
  ['remind me to collect the parcel as soon as I arrive at college', remind('Collect the parcel', 'college', 'enter')],
  ['remind me to buy vegetables when I come out of the metro station', remind('Buy vegetables', 'metro station', 'leave')],
  ['remind me to meet Kiran when I reach Vijayawada', remind('Meet Kiran', 'Vijayawada', 'enter')],
  ['this is my office', { kind: 'here', name: 'office' }],
  ['this is home', { kind: 'here', name: 'home' }],
  ['This is my house', { kind: 'here', name: 'home' }],
  ['save this place as gym', { kind: 'here', name: 'gym' }],
  ['remember this location as Tea stall', { kind: 'here', name: 'Tea stall' }],
  ["I'm at office now, save it", { kind: 'here', name: 'office' }],
  ['set my home location here', { kind: 'here', name: 'home' }],
  ['show my places', { kind: 'list' }],
  ['list my place reminders', { kind: 'list' }],
  ['which places do you know', { kind: 'list' }],
  ['forget my office location', { kind: 'forget', name: 'office' }],
])('%s', (text, want) => {
  expect(parsePlace(text)).toEqual(want);
});

test.each([
  'remind me to call Ravi when I get up', 'remind me to drink water when I wake up', 'remind me to pay when I get paid', 'remind me to buy milk at 6', 'remind me to reply when I get a call', 'remind me to celebrate when I reach level 5',
  'remind me to tell Ravi when I get his message', 'remind me to buy milk', 'remind me when the match starts', 'remind me to thank them when I leave the job', 'this is my sister', 'this is good', 'this is my number', 'save this as a pdf',
  'remember this as my note', 'I am at home', 'I am at office', 'when I reach home I sleep', 'open maps', 'show places near me', 'find places to visit', 'forget this place', 'when will I reach home', 'remind me to sleep when I go to bed', 'call me when you reach home', 'text Ravi when I reach home',
])('something else: %s', text => {
  expect(parsePlace(text)).toBeNull();
});

test('said back', () => {
  expect([placeWhen({ on: 'leave', place: 'office' }), placeWhen({ on: 'enter', place: 'home', every: true }), placeWhen({ on: 'leave', place: '' })]).toEqual(['when you leave office', 'every time you reach home', 'when you leave this place']);
});

test('said the way people say it', () => {
  const at = (place: string) => placeWhen({ on: 'enter', place });
  expect([at('market'), at('home'), at('bus stop'), at("Ravi's house"), at('office')]).toEqual(['when you reach the market', 'when you reach home', 'when you reach the bus stop', "when you reach Ravi's house", 'when you reach office']);
});
