// Finds listings whose title suggests another version of the card.
const otherVersion = (() => {
  const TITLE_WORDS = [
    ["Chinese", /\b(chinese|chn)\b/i],
    ["Japanese", /\b(japanese|jpn?)\b/i],
    ["Korean", /\b(korean|kor)\b/i],
    ["Thai", /\bthai\b/i],
    ["Indonesian", /\bindonesian\b/i],
    ["German", /\bgerman\b/i],
    ["French", /\bfrench\b/i],
    ["Italian", /\bitalian\b/i],
    ["Spanish", /\bspanish\b/i],
    ["Portuguese", /\bportuguese\b/i],
    ["proxy", /\bprox(y|ies)\b/i],
    ["replica", /\breplica\b/i],
    ["fan art", /\bfan[ -]?(art|made)\b/i],
  ];

  // What a seller's title says that does not fit this listing, such as "Chinese"
  // or "157/128", or null. Only listings with photos have a title.
  return (title, language = "") => {
    if (!title) return null;
    const text = title.replace(/\b(not|non)[ -]+\w+/gi, "");
    const word = TITLE_WORDS.find(([name, pattern]) => pattern.test(text) && !language.includes(name));
    if (word) return word[0];

    // The page address ends in the card number: /mewtwo-ex-151-128
    const card = /-(\d{1,3})-(\d{2,3})\/?$/.exec(location.pathname);
    const numbers = [...text.matchAll(/\b(\d{1,3})\/(\d{2,3})\b/g)].filter(([, n, of]) => n !== of);
    if (!card || !numbers.length) return null;
    return numbers.some(([, n]) => Number(n) === Number(card[1])) ? null : numbers[0][0];
  };
})();
