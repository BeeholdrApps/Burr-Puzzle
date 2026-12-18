// The puzzles, from easiest to hardest. Find more with tools/finder.html.
// Each one starts in its own way, and none makes you repeat the same moves over and over.
//   code:  which piece has each cell in the middle (see README.md)
//   first: the fewest moves it takes to get the first piece out
//   total: how many moves the computer needed to take it all apart
const LEVELS = {
  // The burr with 6 pieces
  6: [
    // Solid inside, with one plain stick as the key
    { code: '03004444442253054444442153551311', first: 1, total: 8 },
    { code: '20004024442533551121132113111111', first: 1, total: 8 },
    // Gaps inside, so pieces have to be shuffled around first
    { code: '0.0.442..35555....22332.5...1.1.', first: 2, total: 9 },
    { code: '0.0..044.322..554442.3221...1.11', first: 3, total: 11 },
    { code: '0.0.442233.003....22.3.1..551.1.', first: 4, total: 14 },
    { code: '03000..43.2.5.5544.43.2.3..51311', first: 5, total: 13 },
    { code: '0.0.444.43203350.4....25.3551.1.', first: 6, total: 10 },
    { code: '0.0.442443...555..2.33...3...111', first: 7, total: 12 },
  ],
  // The burr with 12 pieces
  12: [
    // Solid inside, with one plain stick as the key
    { code: '010107570811488118460755a177a0114868aa7a4966557b92334423392323b5233bbb3323432353', first: 1, total: 21 },
    // Gaps inside, so pieces have to be shuffled around first
    { code: '0.4.015788.84001660..75..a7a.01.4.8.55a7999955..9999999999.32.55...72.3b..2..723', first: 1, total: 23 },
    { code: '.1.....10081.0.166010...aa......888..5..94.9bb..9.39449....6...52b.72b33...32.5.', first: 2, total: 28 },
    { code: '.6.1.70...814...1..1.1.a.aaa...1...8.a.a.99.bbb7.9.9...36..3.752b.b..bb326.62723', first: 3, total: 30 },
    { code: '06.1.157..11...81641.....1.aa..a84.8.57...99.577...3...9364327...b.7...b2..6....', first: 4, total: 29 },
    { code: '0606..078..88.0.8.4..1a..11.a01.88...57.4.9..5..293.9.23.64.5.bbb3.7b23b..2.2.23', first: 5, total: 28 },
  ],
};
