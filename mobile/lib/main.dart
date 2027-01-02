import 'package:flutter/material.dart';

import 'screens/auth.dart';
import 'screens/customer.dart';
import 'screens/driver.dart';
import 'state.dart';
import 'widgets.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const GoCampcussApp());
}

class GoCampcussApp extends StatefulWidget {
  const GoCampcussApp({super.key});
  @override
  State<GoCampcussApp> createState() => _GoCampcussAppState();
}

class _GoCampcussAppState extends State<GoCampcussApp> {
  @override
  void initState() {
    super.initState();
    app.init();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Go Campcuss',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(),
      home: ListenableBuilder(
        listenable: app,
        builder: (context, _) {
          if (app.booting) return const _Splash();
          if (app.bootError != null && app.user == null) return _BootError(app.bootError!);
          final u = app.user;
          if (u == null) return const AuthScreen();
          switch (u.role) {
            case 'customer':
              return const CustomerShell();
            case 'driver':
              return const DriverShell();
            default:
              return const _AdminNotice();
          }
        },
      ),
    );
  }
}

class _Splash extends StatelessWidget {
  const _Splash();
  @override
  Widget build(BuildContext context) => const Scaffold(
        backgroundColor: brand,
        body: Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(Icons.two_wheeler, color: Colors.white, size: 72),
            SizedBox(height: 12),
            Text('Go Campcuss', style: TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800)),
            SizedBox(height: 24),
            SizedBox(width: 26, height: 26, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 3)),
          ]),
        ),
      );
}

class _BootError extends StatelessWidget {
  final String msg;
  const _BootError(this.msg);
  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Icon(Icons.cloud_off, size: 56, color: mute),
              const SizedBox(height: 12),
              Text(msg, textAlign: TextAlign.center),
              const SizedBox(height: 20),
              FilledButton(onPressed: app.reload, child: const Text('Coba lagi')),
              const SizedBox(height: 10),
              OutlinedButton(onPressed: () => serverDialog(context), child: const Text('Ubah alamat server')),
            ]),
          ),
        ),
      );
}

class _AdminNotice extends StatelessWidget {
  const _AdminNotice();
  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Icon(Icons.admin_panel_settings, size: 56, color: brand),
              const SizedBox(height: 12),
              const Text('Akun admin dikelola lewat website.', textAlign: TextAlign.center, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
              const SizedBox(height: 20),
              OutlinedButton(onPressed: app.logout, child: const Text('Keluar')),
            ]),
          ),
        ),
      );
}
