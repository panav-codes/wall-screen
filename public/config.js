/* The one file to edit. Used by the page and by the Worker. Nothing secret goes in here. */
globalThis.WALL = {
  // Where the screen hangs. Used for the clock, for calendar times, and for questions like "will it rain?"
  place: { city: 'New York', region: 'New York', country: 'US', timezone: 'America/New_York' },

  // The page goes black and the microphone goes off between these hours (24-hour clock).
  night: { from: 22, to: 5 },

  // How hours are counted. The first category with a word in the event's title wins, so put the most specific first.
  // A star matches any ending: "learn*" covers learning and learned. work: true counts towards "hours worked".
  categories: [
    { id: 'job1', name: 'Acme', words: ['acme'], work: true },
    { id: 'job2', name: 'Northwind', words: ['northwind'], work: true },
    { id: 'learn', name: 'Learning', words: ['learn*', 'course', 'class', 'study*', 'reading', 'writing'] },
    { id: 'health', name: 'Health', words: ['gym', 'walk*', 'run', 'running', 'meditat*', 'workout', 'yoga', 'doctor', 'dentist', 'physio', 'stretch*'] },
    { id: 'rest', name: 'Break', words: ['meal', 'lunch', 'dinner', 'breakfast', 'coffee', 'nap', 'rest', 'wind-down', 'snack'] },
    { id: 'focus', name: 'Focus', words: ['deep work', 'call', 'calls', 'meeting', 'meetings', 'planning', 'stand-up', 'sync', 'work'], work: true },
    { id: 'life', name: 'Personal', words: ['drive', 'errand', 'errands', 'family', 'friend', 'friends', 'vacation', 'flight', 'groceries', 'haircut', 'laundry', 'party', 'shopping'] },
  ],

  // Extra house rules for Claude, in plain words. Leave empty if you have none.
  rules: 'Work meetings get generic titles such as "Acme meeting", with no project or person names.',
};
