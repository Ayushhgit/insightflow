import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

/// The server's answer to an upload.
class Reply {
  const Reply(this.status, {this.settings, this.quotaReached = false});

  final int status;

  /// The project's settings.
  final Map<String, Object?>? settings;

  /// True when the project's monthly quota is used up.
  final bool quotaReached;
}

/// `POST {apiHost}/i`, the only request the SDK makes (docs/app-protocol.md, "Upload").
class Api {
  Api(String apiHost, {http.Client? client})
      : _url = Uri.parse('${apiHost.replaceFirst(RegExp(r'/+$'), '')}/i'),
        _client = client ?? http.Client();

  static const Duration _patience = Duration(seconds: 20);

  final Uri _url;
  final http.Client _client;

  /// Sends [body]. Throws when the server cannot be reached.
  Future<Reply> post(Uint8List body) async {
    // Plain text, as from the web tracker: a browser then sends it to another host without asking first.
    final response =
        await _client.post(_url, headers: const {'Content-Type': 'text/plain'}, body: body).timeout(_patience);
    Object? answer;
    try {
      answer = jsonDecode(response.body);
    } on FormatException {
      // An error page of a proxy, for example.
    }
    final fields = answer is Map<String, Object?> ? answer : const <String, Object?>{};
    final settings = fields['config'];
    return Reply(
      response.statusCode,
      settings: settings is Map<String, Object?> ? settings : null,
      quotaReached: fields['quota'] == 1,
    );
  }

  /// Asks for the settings of project [key] without sending anything about the visitor.
  Future<Reply> fetchSettings(String key, int now) =>
      post(utf8.encode('${jsonEncode({'k': key, 't': now, 'e': <Object>[]})}\n'));
}
