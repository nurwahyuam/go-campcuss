import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'models.dart';

/// Alamat bawaan untuk emulator Android (10.0.2.2 = komputer yang menjalankan emulator).
const defaultServer = 'http://10.0.2.2:8080';

class AppState extends ChangeNotifier {
  late SharedPreferences prefs;
  final api = Api(defaultServer);
  AppConfig? config;
  User? user;
  bool booting = true;
  String? bootError;
  Timer? _poll;

  String get server => api.base;

  Future<void> init() async {
    prefs = await SharedPreferences.getInstance();
    api.base = prefs.getString('server') ?? defaultServer;
    api.token = prefs.getString('token');
    api.onUnauthorized = () => logout();
    await reload();
  }

  Future<void> reload() async {
    booting = true;
    bootError = null;
    notifyListeners();
    try {
      await loadConfig();
      if (api.token != null) {
        await refreshMe();
        _startPoll();
      }
    } catch (e) {
      bootError = errText(e);
    }
    booting = false;
    notifyListeners();
  }

  Future<void> loadConfig() async {
    config = AppConfig(await api.get('/config') as Map);
  }

  Future<void> setServer(String url) async {
    var u = url.trim();
    while (u.endsWith('/')) {
      u = u.substring(0, u.length - 1);
    }
    if (!u.startsWith('http://') && !u.startsWith('https://')) u = 'http://$u';
    api.base = u;
    await prefs.setString('server', u);
    await reload();
  }

  Future<void> refreshMe() async {
    final j = await api.get('/me');
    user = User((j is Map && j['user'] is Map) ? j['user'] as Map : j as Map);
    notifyListeners();
  }

  Future<void> _auth(dynamic res) async {
    final m = res as Map;
    api.token = m['token'] as String;
    user = User(m['user'] as Map);
    await prefs.setString('token', api.token!);
    _startPoll();
    notifyListeners();
  }

  Future<void> login(String email, String password) async =>
      _auth(await api.post('/auth/login', {'email': email.trim(), 'password': password}));

  Future<void> register(Map<String, dynamic> body) async => _auth(await api.post('/auth/register', body));

  void _startPoll() {
    _poll?.cancel();
    _poll = Timer.periodic(const Duration(seconds: 5), (_) async {
      if (api.token == null) return;
      try {
        await refreshMe();
      } catch (_) {}
    });
  }

  Future<void> logout() async {
    _poll?.cancel();
    api.token = null;
    user = null;
    await prefs.remove('token');
    notifyListeners();
  }
}

final app = AppState();
