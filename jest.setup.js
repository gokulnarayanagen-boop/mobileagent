// No test goes online: one that needs an answer from the web gives its own fetch.
globalThis.fetch = () => Promise.reject(new TypeError('Network request failed'));
