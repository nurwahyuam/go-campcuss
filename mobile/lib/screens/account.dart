import 'package:flutter/material.dart';

import '../api.dart';
import '../state.dart';
import '../util.dart';
import '../widgets.dart';
import 'auth.dart';

/// Tab Akun bersama untuk customer dan driver. [extra] diletakkan di bawah kartu profil.
class AccountTab extends StatelessWidget {
  final List<Widget> extra;
  const AccountTab({super.key, this.extra = const []});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: app,
      builder: (context, _) {
        final u = app.user!;
        final isCust = u.role == 'customer';
        return ListView(padding: const EdgeInsets.fromLTRB(16, 12, 16, 24), children: [
          Panel(
            child: Row(children: [
              Stack(children: [
                Avatar(dataUrl: u.avatar, name: u.name, size: 64),
                if (isCust)
                  Positioned(
                    right: 0,
                    bottom: 0,
                    child: GestureDetector(
                      onTap: () => guard(context, () async {
                        final img = await pickImageSheet(context, front: true, maxSide: 520);
                        if (img == null) return;
                        await app.api.put('/me/avatar', {'image': img});
                        await app.refreshMe();
                        if (context.mounted) toast(context, 'Foto profil disimpan');
                      }),
                      child: const CircleAvatar(radius: 12, backgroundColor: brand, child: Icon(Icons.photo_camera, size: 14, color: Colors.white)),
                    ),
                  ),
              ]),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(u.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17), overflow: TextOverflow.ellipsis),
                  Text(u.email, style: const TextStyle(color: mute, fontSize: 13), overflow: TextOverflow.ellipsis),
                  Text(u.phone, style: const TextStyle(color: mute, fontSize: 13)),
                  if (!isCust) Padding(padding: const EdgeInsets.only(top: 4), child: Text('★ ${u.rating.toStringAsFixed(1)} (${u.ratingCount})', style: const TextStyle(fontWeight: FontWeight.w700))),
                ]),
              ),
            ]),
          ),
          if (isCust && !u.hasAvatar)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Panel(color: const Color(0xFFFFF4DD), child: const Row(children: [Icon(Icons.info_outline, color: sun), SizedBox(width: 10), Expanded(child: Text('Foto profil wajib diunggah sebelum memesan. Ketuk ikon kamera di atas.'))])),
            ),
          ...extra,
          Section('Pengaturan', Panel(
            padding: EdgeInsets.zero,
            child: Column(children: [
              ListTile(leading: const Icon(Icons.edit_outlined), title: const Text('Ubah nama & nomor HP'), onTap: () => _editProfile(context)),
              const Divider(height: 1),
              ListTile(leading: const Icon(Icons.lock_outline), title: const Text('Ganti kata sandi'), onTap: () => _changePass(context)),
              const Divider(height: 1),
              ListTile(leading: const Icon(Icons.dns_outlined), title: const Text('Alamat server'), subtitle: Text(app.server), onTap: () => serverDialog(context)),
              const Divider(height: 1),
              ListTile(leading: const Icon(Icons.logout, color: coral), title: const Text('Keluar', style: TextStyle(color: coral)), onTap: app.logout),
            ]),
          )),
        ]);
      },
    );
  }

  Future<void> _editProfile(BuildContext context) async {
    final u = app.user!;
    final n = TextEditingController(text: u.name), p = TextEditingController(text: u.phone);
    final ok = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text('Ubah profil'),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(controller: n, decoration: const InputDecoration(labelText: 'Nama')),
          const SizedBox(height: 10),
          TextField(controller: p, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Nomor HP')),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Batal')),
          FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(90, 42)), onPressed: () => Navigator.pop(d, true), child: const Text('Simpan')),
        ],
      ),
    );
    if (ok != true) return;
    await guard(context, () async {
      await app.api.patch('/me', {'name': n.text.trim(), 'phone': p.text.trim()});
      await app.refreshMe();
      if (context.mounted) toast(context, 'Profil diperbarui');
    });
  }

  Future<void> _changePass(BuildContext context) async {
    final cur = TextEditingController(), nw = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text('Ganti kata sandi'),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(controller: cur, obscureText: true, decoration: const InputDecoration(labelText: 'Kata sandi saat ini')),
          const SizedBox(height: 10),
          TextField(controller: nw, obscureText: true, decoration: const InputDecoration(labelText: 'Kata sandi baru')),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Batal')),
          FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(90, 42)), onPressed: () => Navigator.pop(d, true), child: const Text('Ganti')),
        ],
      ),
    );
    if (ok != true) return;
    await guard(context, () async {
      if (nw.text.length < 8) throw ApiError('Kata sandi baru minimal 8 karakter');
      await app.api.put('/me/password', {'current': cur.text, 'new': nw.text});
      if (context.mounted) toast(context, 'Kata sandi diganti');
    });
  }
}
