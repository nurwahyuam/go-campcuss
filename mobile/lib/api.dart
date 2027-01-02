import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

class ApiError implements Exception {
  final String message;
  final int status;
  ApiError(this.message, [this.status = 0]);
  @override
  String toString() => message;
}

/// Pesan error yang ramah untuk ditampilkan ke pengguna.
String errText(Object e) => e is ApiError ? e.message : 'Terjadi kesalahan: $e';

/// Klien tipis untuk backend Go yang sama dengan website (semua endpoint di bawah /api).
class Api {
  String base;
  String? token;
  void Function()? onUnauthorized;

  Api(this.base);

  Uri _u(String path) => Uri.parse('$base/api$path');

  /// URL publik foto lokasi kampus (tanpa login).
  String locationImage(String id) => '$base/api/locations/$id/image';

  Future<dynamic> _send(String method, String path, {Object? body}) async {
    final req = http.Request(method, _u(path));
    req.headers['Content-Type'] = 'application/json';
    final t = token;
    if (t != null) req.headers['Authorization'] = 'Bearer $t';
    if (body != null) req.body = jsonEncode(body);
    http.StreamedResponse res;
    try {
      res = await req.send().timeout(const Duration(seconds: 25));
    } on TimeoutException {
      throw ApiError('Server tidak merespons. Periksa koneksi lalu coba lagi.');
    } on SocketException {
      throw ApiError('Tidak bisa terhubung ke server ($base). Periksa alamat server dan koneksi internet.');
    } on http.ClientException {
      throw ApiError('Tidak bisa terhubung ke server ($base). Periksa alamat server dan koneksi internet.');
    }
    final text = await res.stream.bytesToString();
    dynamic data;
    if (text.isNotEmpty) {
      try {
        data = jsonDecode(text);
      } catch (_) {}
    }
    if (res.statusCode >= 400) {
      if (res.statusCode == 401 && token != null) onUnauthorized?.call();
      final msg = (data is Map && data['error'] != null) ? data['error'].toString() : 'Kesalahan server (${res.statusCode})';
      throw ApiError(msg, res.statusCode);
    }
    return data;
  }

  Future<dynamic> get(String p) => _send('GET', p);
  Future<dynamic> post(String p, [Object? body]) => _send('POST', p, body: body ?? {});
  Future<dynamic> put(String p, Object body) => _send('PUT', p, body: body);
  Future<dynamic> patch(String p, Object body) => _send('PATCH', p, body: body);
  Future<dynamic> delete(String p) => _send('DELETE', p);
}
