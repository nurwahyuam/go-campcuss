import 'package:flutter/material.dart';

import '../state.dart';
import '../util.dart';
import '../widgets.dart';

Future<void> serverDialog(BuildContext context) async {
  final c = TextEditingController(text: app.server);
  final ok = await showDialog<bool>(
    context: context,
    builder: (d) => AlertDialog(
      title: const Text('Alamat server'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        TextField(controller: c, keyboardType: TextInputType.url, decoration: const InputDecoration(hintText: 'http://192.168.1.10:8080')),
        const SizedBox(height: 8),
        const Text('Emulator Android: http://10.0.2.2:8080\nHP asli: alamat IP komputer di WiFi yang sama, atau domain server.', style: TextStyle(fontSize: 12, color: mute)),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Batal')),
        FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(90, 42)), onPressed: () => Navigator.pop(d, true), child: const Text('Simpan')),
      ],
    ),
  );
  if (ok == true) await app.setServer(c.text);
}

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});
  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  bool register = false;
  String role = 'customer';
  bool busy = false, show = false;
  final name = TextEditingController(), email = TextEditingController(), phone = TextEditingController(), pass = TextEditingController();
  final plate = TextEditingController(), model = TextEditingController(), color = TextEditingController();

  Future<void> submit() async {
    if (email.text.trim().isEmpty || pass.text.isEmpty) return toast(context, 'Isi email dan kata sandi', error: true);
    setState(() => busy = true);
    final ok = await guard(context, () async {
      if (!register) {
        await app.login(email.text, pass.text);
      } else {
        await app.register({
          'name': name.text.trim(),
          'email': email.text.trim(),
          'phone': phone.text.trim(),
          'password': pass.text,
          'role': role,
          if (role == 'driver') 'vehicle': {'type': 'motor', 'plate': plate.text.trim().toUpperCase(), 'model': model.text.trim(), 'color': color.text.trim()},
        });
      }
    });
    if (mounted && !ok) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.fromLTRB(22, 18, 22, 28), children: [
          Align(alignment: Alignment.centerRight, child: IconButton(icon: const Icon(Icons.dns_outlined), tooltip: 'Alamat server', onPressed: () => serverDialog(context))),
          const Icon(Icons.two_wheeler, size: 54, color: brand),
          const SizedBox(height: 8),
          Text(register ? 'Buat akun' : 'Masuk', style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: ink)),
          Text(app.config?.campusName ?? 'Go Campcuss', style: const TextStyle(color: mute)),
          const SizedBox(height: 22),
          if (register) ...[
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'customer', label: Text('Penumpang'), icon: Icon(Icons.person)),
                ButtonSegment(value: 'driver', label: Text('Driver motor'), icon: Icon(Icons.two_wheeler)),
              ],
              selected: {role},
              onSelectionChanged: (s) => setState(() => role = s.first),
            ),
            const SizedBox(height: 14),
            TextField(controller: name, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Nama lengkap')),
            const SizedBox(height: 12),
            TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Nomor HP')),
            const SizedBox(height: 12),
          ],
          TextField(controller: email, keyboardType: TextInputType.emailAddress, autocorrect: false, decoration: const InputDecoration(labelText: 'Email')),
          const SizedBox(height: 12),
          TextField(
            controller: pass,
            obscureText: !show,
            decoration: InputDecoration(labelText: 'Kata sandi', suffixIcon: IconButton(icon: Icon(show ? Icons.visibility_off : Icons.visibility), onPressed: () => setState(() => show = !show))),
            onSubmitted: (_) => submit(),
          ),
          if (register && role == 'driver') ...[
            const SizedBox(height: 18),
            const Text('Motor kamu', style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            TextField(controller: plate, textCapitalization: TextCapitalization.characters, decoration: const InputDecoration(labelText: 'Plat nomor')),
            const SizedBox(height: 12),
            TextField(controller: model, decoration: const InputDecoration(labelText: 'Merek / tipe (mis. Honda Beat)')),
            const SizedBox(height: 12),
            TextField(controller: color, decoration: const InputDecoration(labelText: 'Warna')),
            const SizedBox(height: 10),
            const Text('Setelah daftar, unggah foto, KTP, KTM, dan SIM C. Akun aktif setelah admin menyetujui.', style: TextStyle(fontSize: 12, color: mute)),
          ],
          const SizedBox(height: 22),
          FilledButton(onPressed: busy ? null : submit, child: busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white)) : Text(register ? 'Daftar' : 'Masuk')),
          const SizedBox(height: 10),
          TextButton(onPressed: () => setState(() => register = !register), child: Text(register ? 'Sudah punya akun? Masuk' : 'Belum punya akun? Daftar')),
        ]),
      ),
    );
  }
}
