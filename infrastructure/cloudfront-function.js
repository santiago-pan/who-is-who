// CloudFront Function (viewer request, runtime cloudfront-js-2.0).
//
// Maps each game's entry URL to its index.html object in the private S3 bucket.
// Only the exact entry paths are rewritten: a missing script, stylesheet or image
// still returns an error instead of silently serving HTML. The browser URL, including
// query parameters such as ?room=K7X92BQM, is left untouched.
//
// To add a game, add its folder name to GAMES.
var GAMES = ['who-is-who'];

function handler(event) {
  var request = event.request;
  for (var i = 0; i < GAMES.length; i++) {
    var base = '/' + GAMES[i];
    if (request.uri === base || request.uri === base + '/') {
      request.uri = base + '/index.html';
      break;
    }
  }
  return request;
}
