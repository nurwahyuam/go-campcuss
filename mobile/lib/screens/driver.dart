import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../state.dart';
import '../util.dart';
import '../widgets.dart';
import 'account.dart';
import 'chat.dart';

class DriverShell extends StatefulWidget {
  const DriverShell({super.key});
  @override
  State<DriverShell> createState() => _DriverShellState();
}

class _DriverShellState extends State<DriverShell> {
  int tab = 0;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: app,
      builder: (context, _) {
        final u = app.user!;
        final pages = <Widget>[
          u.status == 'active' ? const DriverHome() : _Pending(u.status),
          const EarningsView(),
          AccountTab(extra: const [DocsPanel(), QrisPanel()]),
        ];
        return Scaffold(
          appBar: AppBar(title: Text(const ['Go Campcuss Driver', 'Penghasilan', 'Akun'][tab], style: const TextStyle(fontWeight: FontWeight.w800))),
          body: IndexedStack(index: tab, children: pages),
          bottomNavigationBar: NavigationBar(
            selectedIndex: tab,
            onDestinationSelected: (i) => setState(() => tab = i),
            destinations: const [
              NavigationDestination(icon: Icon(Icons.two_wheeler), label: 'Order'),
              NavigationDestination(icon: Icon(Icons.payments_outlined), label: 'Penghasilan'),
              NavigationDestination(icon: Icon(Icons.person_outline), label: 'Akun'),
            ],
          ),
        );
      },
    );
  }
}

class _Pending extends StatelessWidget {
  final String status;
  const _Pending(this.status);
  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(status == 'suspended' ? Icons.block : Icons.hourglass_top, size: 56, color: sun),
            const SizedBox(height: 12),
            Text(status == 'suspended' ? 'Akun kamu ditangguhkan. Hubungi admin kampus.' : 'Akun menunggu persetujuan admin. Kamu bisa melengkapi dokumen di tab Akun.', textAlign: TextAlign.center),
          ]),
        ),
      );
}

// ---------------------------------------------------------------- beranda driver

class DriverHome extends StatefulWidget {
  const DriverHome({super.key});
  @override
  State<DriverHome> createState() => _DriverHomeState();
}

class _DriverHomeState extends State<DriverHome> {
  List<Order> offers = [];
  Timer? poll, gps;
  bool busy = false;
  String? error;
  String? activeId;

  @override
  void initState() {
    super.initState();
    activeId = app.user!.activeOrder.isEmpty ? null : app.user!.activeOrder;
    app.addListener(_sync);
    poll = Timer.periodic(const Duration(seconds: 4), (_) => loadOffers());
    gps = Timer.periodic(const Duration(seconds: 5), (_) => sendLoc());
    loadOffers();
  }

  @override
  void dispose() {
    app.removeListener(_sync);
    poll?.cancel();
    gps?.cancel();
    super.dispose();
  }

  void _sync() {
    final a = app.user?.activeOrder ?? '';
    if (a.isNotEmpty && a != activeId && mounted) setState(() => activeId = a);
  }

  Future<void> sendLoc() async {
    if (app.user?.online != true) return;
    try {
      final p = await currentPosition();
      await app.api.post('/driver/location', {'lat': p.latitude, 'lng': p.longitude, 'heading': p.heading.isNaN ? 0 : p.heading});
    } catch (_) {}
  }

  Future<void> loadOffers() async {
    final u = app.user;
    if (u == null || !u.online || activeId != null) return;
    try {
      final r = await app.api.get('/driver/available') as List;
      if (!mounted) return;
      setState(() {
        offers = r.map((e) => Order(e as Map)).toList();
        error = null;
      });
    } catch (e) {
      if (mounted) setState(() => error = errText(e));
    }
  }

  Future<void> toggle(bool on) async {
    setState(() => busy = true);
    await guard(context, () async {
      if (on) {
        final p = await currentPosition();
        await app.api.post('/driver/status', {'online': true, 'lat': p.latitude, 'lng': p.longitude});
      } else {
        await app.api.post('/driver/status', {'online': false});
        offers = [];
      }
      await app.refreshMe();
      await loadOffers();
    });
    if (mounted) setState(() => busy = false);
  }

  Future<void> accept(Order o) async {
    setState(() => busy = true);
    await guard(context, () async {
      final r = await app.api.post('/orders/${o.id}/accept') as Map;
      await app.refreshMe();
      setState(() => activeId = r['id'].toString());
    });
    if (mounted) {
      setState(() => busy = false);
      loadOffers();
    }
  }

  @override
  Widget build(BuildContext context) {
    final u = app.user!;
    if (!u.profileComplete) {
      return ListView(padding: const EdgeInsets.all(16), children: const [
        Panel(color: Color(0xFFFFF4DD), child: Text('Lengkapi dan tunggu persetujuan semua dokumen (foto, KTP, KTM, SIM C) sebelum bisa online.', style: TextStyle(fontWeight: FontWeight.w600))),
        DocsPanel(),
      ]);
    }
    if (activeId != null) {
      return ActiveJob(key: ValueKey(activeId), orderId: activeId!, onClose: () => setState(() => activeId = null));
    }
    return RefreshIndicator(
      onRefresh: () async {
        await app.refreshMe();
        await loadOffers();
      },
      child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
        Panel(
          child: Row(children: [
            Icon(Icons.circle, size: 14, color: u.online ? brand : mute),
            const SizedBox(width: 10),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(u.online ? 'Kamu online' : 'Kamu offline', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
              Text(u.online ? 'Aplikasi harus tetap terbuka agar lokasi terkirim.' : 'Aktifkan untuk menerima order.', style: const TextStyle(color: mute, fontSize: 12)),
            ])),
            Switch(value: u.online, onChanged: busy ? null : toggle),
          ]),
        ),
        if (u.dues > 0)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Panel(
              color: u.overdue ? const Color(0xFFFDECEA) : const Color(0xFFFFF4DD),
              child: Text(u.overdue ? 'Tanggungan ${rp(u.dues)} sudah jatuh tempo. Bayar di tab Penghasilan agar bisa menerima order.' : 'Tanggungan biaya layanan: ${rp(u.dues)}. Bayar di tab Penghasilan.'),
            ),
          ),
        if (error != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(error!, style: const TextStyle(color: coral))),
        Section('Order di sekitar', Column(children: [
          if (!u.online) const Padding(padding: EdgeInsets.all(24), child: Text('Online dulu untuk melihat order.', style: TextStyle(color: mute)))
          else if (offers.isEmpty) const Padding(padding: EdgeInsets.all(24), child: Text('Belum ada order. Menunggu…', style: TextStyle(color: mute))),
          for (final o in offers)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Panel(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Expanded(child: Text('${o.pickupName} → ${o.dropoffName}', style: const TextStyle(fontWeight: FontWeight.w700))),
                    Text(rp(o.earning), style: const TextStyle(fontWeight: FontWeight.w800, color: brand, fontSize: 17)),
                  ]),
                  const SizedBox(height: 6),
                  Wrap(spacing: 8, children: [
                    Chip2('${o.distanceKm.toStringAsFixed(1)} km', mute),
                    if (o.pickupDistanceKm != null) Chip2('jemput ${o.pickupDistanceKm!.toStringAsFixed(1)} km', sun),
                    Chip2(o.payment == 'qris' ? 'QRIS' : 'Tunai', brand),
                  ]),
                  if (o.notes.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text('Catatan: ${o.notes}', style: const TextStyle(fontSize: 12, color: mute))),
                  const SizedBox(height: 10),
                  FilledButton(onPressed: busy ? null : () => accept(o), child: const Text('Ambil order')),
                ]),
              ),
            ),
        ])),
      ]),
    );
  }
}

// ---------------------------------------------------------------- order aktif

class ActiveJob extends StatefulWidget {
  final String orderId;
  final VoidCallback onClose;
  const ActiveJob({super.key, required this.orderId, required this.onClose});
  @override
  State<ActiveJob> createState() => _ActiveJobState();
}

class _ActiveJobState extends State<ActiveJob> {
  Order? o;
  Timer? t;
  int unread = 0;
  bool busy = false;
  String? error;

  @override
  void initState() {
    super.initState();
    load();
    t = Timer.periodic(const Duration(seconds: 3), (_) => load());
  }

  @override
  void dispose() {
    t?.cancel();
    super.dispose();
  }

  Future<void> load() async {
    try {
      final r = Order(await app.api.get('/orders/${widget.orderId}') as Map);
      int un = unread;
      if (r.active) {
        try {
          un = ((await app.api.get('/orders/${r.id}/chat/meta') as Map)['unread'] as num?)?.toInt() ?? 0;
        } catch (_) {}
      }
      if (!mounted) return;
      setState(() {
        o = r;
        unread = un;
        error = null;
      });
    } catch (e) {
      if (mounted) setState(() => error = errText(e));
    }
  }

  Future<void> go(String status) async {
    setState(() => busy = true);
    await guard(context, () async {
      await app.api.post('/orders/${widget.orderId}/status', {'status': status});
      await load();
      await app.refreshMe();
    });
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final r = o;
    if (r == null) return Center(child: error != null ? Text(error!) : const CircularProgressIndicator());
    final toPickup = r.status == 'accepted' || r.status == 'arrived';
    final pins = <Pin>[Pin(r.pickup, brand, Icons.trip_origin), Pin(r.dropoff, coral, Icons.flag)];
    final c = r.customer;
    String? label;
    String? next;
    switch (r.status) {
      case 'accepted':
        label = 'Saya sudah tiba di titik jemput';
        next = 'arrived';
        break;
      case 'arrived':
        label = 'Mulai perjalanan';
        next = 'ongoing';
        break;
      case 'ongoing':
        label = r.payment == 'qris' ? 'Sudah sampai — minta bayar QRIS' : 'Selesai — terima tunai ${rp(r.fare)}';
        next = r.payment == 'qris' ? 'payment' : 'completed';
        break;
      case 'payment':
        label = 'Uang QRIS sudah masuk — selesaikan';
        next = 'completed';
        break;
    }
    return ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
      Panel(
        color: r.status == 'cancelled' ? const Color(0xFFFDECEA) : alpha(brand, .1),
        child: Row(children: [
          Expanded(child: Text(statusLabel[r.status] ?? r.status, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
          Text(r.code, style: const TextStyle(color: mute, fontSize: 12)),
        ]),
      ),
      const SizedBox(height: 12),
      CampusMap(center: app.config!.center, pins: pins, line: [r.pickup, r.dropoff], height: 240),
      const SizedBox(height: 12),
      Panel(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(toPickup ? 'Jemput di' : 'Antar ke', style: const TextStyle(color: mute, fontSize: 12)),
          Text(toPickup ? r.pickupName : r.dropoffName, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
          const Divider(height: 22),
          Row(children: [
            Text(r.payment == 'qris' ? 'QRIS' : 'Tunai', style: const TextStyle(color: mute)),
            const Spacer(),
            Text('Tarif ${rp(r.fare)}  •  kamu ${rp(r.earning)}', style: const TextStyle(fontWeight: FontWeight.w700)),
          ]),
          if (r.notes.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text('Catatan: ${r.notes}', style: const TextStyle(color: mute, fontSize: 12))),
        ]),
      ),
      if (c != null && r.active) ...[
        const SizedBox(height: 12),
        Panel(
          child: Row(children: [
            const CircleAvatar(backgroundColor: Color(0x1A0B7A5A), child: Icon(Icons.person, color: brand)),
            const SizedBox(width: 12),
            Expanded(child: Text(c['name'].toString(), style: const TextStyle(fontWeight: FontWeight.w700))),
            IconButton(icon: const Icon(Icons.call, color: brand), onPressed: () => callPhone(c['phone']?.toString() ?? '')),
            Badge(
              isLabelVisible: unread > 0,
              label: Text('$unread'),
              child: IconButton(icon: const Icon(Icons.chat_bubble, color: brand), onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ChatScreen(orderId: r.id, title: c['name'].toString())))),
            ),
          ]),
        ),
      ],
      if (r.status == 'payment') Padding(padding: const EdgeInsets.only(top: 10), child: Text(r.paidByCustomer ? 'Customer menyatakan sudah membayar. Cek uang masuk di aplikasi bank/e-wallet kamu.' : 'Menunggu customer membayar QRIS…', style: const TextStyle(color: mute))),
      const SizedBox(height: 14),
      if (next != null) FilledButton(onPressed: busy ? null : () => go(next!), child: Text(label!)),
      if (r.status == 'accepted' || r.status == 'arrived')
        Padding(
          padding: const EdgeInsets.only(top: 10),
          child: OutlinedButton(
            style: OutlinedButton.styleFrom(foregroundColor: coral),
            onPressed: busy ? null : () async {
              setState(() => busy = true);
              await guard(context, () async {
                await app.api.post('/orders/${r.id}/cancel', {'reason': 'Dibatalkan oleh driver'});
                await load();
                await app.refreshMe();
              });
              if (mounted) setState(() => busy = false);
            },
            child: const Text('Batalkan order'),
          ),
        ),
      if (r.status == 'completed') Panel(color: alpha(brand, .1), child: Text('Order selesai. Pendapatanmu ${rp(r.earning)}.', style: const TextStyle(fontWeight: FontWeight.w700))),
      if (!r.active) Padding(padding: const EdgeInsets.only(top: 10), child: FilledButton(onPressed: widget.onClose, child: const Text('Kembali ke order'))),
    ]);
  }
}

// ---------------------------------------------------------------- penghasilan & tanggungan

class EarningsView extends StatefulWidget {
  const EarningsView({super.key});
  @override
  State<EarningsView> createState() => _EarningsViewState();
}

class _EarningsViewState extends State<EarningsView> {
  Map? stats, wallet, pay;
  String? error;
  bool busy = false;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final s = await app.api.get('/driver/stats') as Map;
      final w = await app.api.get('/wallet') as Map;
      final p = await app.api.get('/wallet/pay-info') as Map;
      if (!mounted) return;
      setState(() {
        stats = s;
        wallet = w;
        pay = p;
        error = null;
      });
    } catch (e) {
      if (mounted) setState(() => error = errText(e));
    }
  }

  Future<void> payDues() async {
    final dues = (wallet!['dues'] as num).toInt();
    await guard(context, () async {
      final proof = await pickImageSheet(context, maxSide: 1100);
      if (proof == null) return;
      await app.api.post('/wallet/pay-dues', {'amount': dues, 'note': 'Pembayaran dari aplikasi mobile', 'proof': proof});
      await load();
      await app.refreshMe();
      if (mounted) toast(context, 'Bukti terkirim. Menunggu admin menyetujui.');
    });
  }

  @override
  Widget build(BuildContext context) {
    if (error != null) return Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(error!)));
    if (stats == null) return const Center(child: CircularProgressIndicator());
    final dues = (wallet!['dues'] as num).toInt();
    final pending = (wallet!['pending'] as num?)?.toInt() ?? 0;
    final methods = (pay!['methods'] as List?) ?? [];
    final payQris = decodeDataUrl(pay!['qris']?.toString());
    return RefreshIndicator(
      onRefresh: load,
      child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
        Row(children: [
          Expanded(child: _Stat('Hari ini', rp(stats!['today_earning'] as num), '${stats!['today_trips']} perjalanan')),
          const SizedBox(width: 10),
          Expanded(child: _Stat('Total', rp(stats!['total_earning'] as num), '${stats!['total_trips']} perjalanan')),
        ]),
        Section('Tanggungan biaya layanan', Panel(
          color: dues == 0 ? null : (wallet!['overdue'] == true ? const Color(0xFFFDECEA) : const Color(0xFFFFF4DD)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(rp(dues), style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800)),
            Text(dues == 0 ? 'Tidak ada tanggungan.' : 'Dibayar penuh ke admin dalam ${wallet!['due_days']} hari sejak mulai.', style: const TextStyle(color: mute)),
            if (pending > 0) Padding(padding: const EdgeInsets.only(top: 6), child: Chip2('Pembayaran ${rp(pending)} menunggu persetujuan admin', sun)),
            if (dues > 0 && pending == 0) ...[
              const SizedBox(height: 12),
              if ((pay!['instructions'] ?? '').toString().isNotEmpty) Text(pay!['instructions'].toString(), style: const TextStyle(fontSize: 13)),
              for (final m in methods) Padding(padding: const EdgeInsets.only(top: 6), child: Text('${(m as Map)['name']}  ${m['number']}  a.n. ${m['holder']}', style: const TextStyle(fontWeight: FontWeight.w700))),
              if (payQris != null) Padding(padding: const EdgeInsets.only(top: 10), child: Center(child: Image.memory(payQris, height: 200))),
              const SizedBox(height: 12),
              FilledButton(onPressed: payDues, child: const Text('Kirim bukti pembayaran')),
            ],
          ]),
        )),
      ]),
    );
  }
}

class _Stat extends StatelessWidget {
  final String a, b, c;
  const _Stat(this.a, this.b, this.c);
  @override
  Widget build(BuildContext context) => Panel(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(a, style: const TextStyle(color: mute, fontSize: 12)),
        Text(b, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 19, color: brand)),
        Text(c, style: const TextStyle(color: mute, fontSize: 12)),
      ]));
}

// ---------------------------------------------------------------- dokumen & QRIS (tab Akun)

class DocsPanel extends StatefulWidget {
  const DocsPanel({super.key});
  @override
  State<DocsPanel> createState() => _DocsPanelState();
}

class _DocsPanelState extends State<DocsPanel> {
  Map? data;
  String? up;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final r = await app.api.get('/driver/docs') as Map;
      if (mounted) setState(() => data = r);
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final u = app.user!;
    final states = (data?['states'] as Map?) ?? u.docStates;
    final reviews = (data?['reviews'] as Map?) ?? {};
    final names = {'photo': 'Foto diri', 'ktp': 'KTP', 'ktm': 'KTM', 'sim': u.simLabel};
    return Section('Dokumen driver', Panel(
      padding: EdgeInsets.zero,
      child: Column(children: [
        for (final k in ['photo', 'ktp', 'ktm', 'sim']) ...[
          ListTile(
            title: Text(names[k]!, style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Builder(builder: (_) {
              final st = (states[k] ?? 'missing').toString();
              final reason = (reviews[k] as Map?)?['reason']?.toString() ?? '';
              final txt = {'approved': 'Disetujui', 'pending': 'Menunggu admin', 'rejected': 'Ditolak', 'missing': 'Belum diunggah'}[st] ?? st;
              return Text(st == 'rejected' && reason.isNotEmpty ? '$txt: $reason' : txt, style: TextStyle(color: st == 'approved' ? brand : st == 'rejected' ? coral : mute));
            }),
            trailing: up == k
                ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))
                : (states[k] == 'approved' ? const Icon(Icons.check_circle, color: brand) : OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size(90, 38)), onPressed: () => _upload(k), child: Text(states[k] == null || states[k] == 'missing' ? 'Unggah' : 'Ganti'))),
          ),
          if (k != 'sim') const Divider(height: 1),
        ],
      ]),
    ));
  }

  Future<void> _upload(String kind) async {
    setState(() => up = kind);
    await guard(context, () async {
      final img = await pickImageSheet(context, front: kind == 'photo', maxSide: 1100);
      if (img == null) return;
      await app.api.put('/driver/docs/$kind', {'image': img});
      await app.refreshMe();
      await load();
      if (mounted) toast(context, 'Terkirim, menunggu persetujuan admin');
    });
    if (mounted) setState(() => up = null);
  }
}

class QrisPanel extends StatefulWidget {
  const QrisPanel({super.key});
  @override
  State<QrisPanel> createState() => _QrisPanelState();
}

class _QrisPanelState extends State<QrisPanel> {
  Map? q;
  bool loaded = false;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      q = await app.api.get('/qris') as Map;
    } on ApiError catch (e) {
      if (e.status == 404) q = null; // belum ada QRIS
    } catch (_) {}
    if (mounted) setState(() => loaded = true);
  }

  @override
  Widget build(BuildContext context) {
    final bytes = decodeDataUrl(q?['image']?.toString());
    final st = q?['status']?.toString() ?? '';
    return Section('QRIS untuk menerima pembayaran', Panel(
      child: Column(children: [
        if (bytes != null) Image.memory(bytes, height: 180) else Text(loaded ? 'Belum ada QRIS. Unggah agar customer bisa bayar non-tunai.' : 'Memuat…', style: const TextStyle(color: mute)),
        if (st.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Chip2({'approved': 'Disetujui', 'pending': 'Menunggu admin', 'rejected': 'Ditolak'}[st] ?? st, st == 'approved' ? brand : st == 'rejected' ? coral : sun)),
        const SizedBox(height: 10),
        OutlinedButton(
          onPressed: () => guard(context, () async {
            final img = await pickImageSheet(context, maxSide: 900);
            if (img == null) return;
            await app.api.put('/driver/qris', {'image': img});
            await load();
          }),
          child: Text(bytes == null ? 'Unggah QRIS' : 'Ganti QRIS'),
        ),
      ]),
    ));
  }
}
