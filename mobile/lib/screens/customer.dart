import 'dart:async';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../api.dart';
import '../models.dart';
import '../state.dart';
import '../util.dart';
import '../widgets.dart';
import 'account.dart';
import 'chat.dart';

class CustomerShell extends StatefulWidget {
  const CustomerShell({super.key});
  @override
  State<CustomerShell> createState() => _CustomerShellState();
}

class _CustomerShellState extends State<CustomerShell> {
  int tab = 0;
  String? trackId; // pesanan yang sedang dilacak (tetap tampil sampai ditutup, agar bisa memberi rating)

  @override
  void initState() {
    super.initState();
    trackId = app.user?.activeOrder.isNotEmpty == true ? app.user!.activeOrder : null;
    app.addListener(_sync);
  }

  @override
  void dispose() {
    app.removeListener(_sync);
    super.dispose();
  }

  void _sync() {
    final a = app.user?.activeOrder ?? '';
    if (a.isNotEmpty && a != trackId && mounted) setState(() => trackId = a);
  }

  @override
  Widget build(BuildContext context) {
    final pages = <Widget>[
      trackId != null
          ? TrackView(key: ValueKey(trackId), orderId: trackId!, onClose: () => setState(() => trackId = null))
          : BookView(onCreated: (id) => setState(() => trackId = id)),
      const HistoryView(),
      const AccountTab(),
    ];
    return Scaffold(
      appBar: AppBar(title: Text(const ['Go Campcuss', 'Riwayat', 'Akun'][tab], style: const TextStyle(fontWeight: FontWeight.w800))),
      body: IndexedStack(index: tab, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        onDestinationSelected: (i) => setState(() => tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.two_wheeler), label: 'Pesan'),
          NavigationDestination(icon: Icon(Icons.history), label: 'Riwayat'),
          NavigationDestination(icon: Icon(Icons.person_outline), label: 'Akun'),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- pesan

class BookView extends StatefulWidget {
  final void Function(String orderId) onCreated;
  const BookView({super.key, required this.onCreated});
  @override
  State<BookView> createState() => _BookViewState();
}

class _BookViewState extends State<BookView> with WidgetsBindingObserver {
  Loc? to;
  LatLng? me; // posisi GPS customer = titik jemput
  String meAddr = '';
  String payment = 'cash';
  final notes = TextEditingController();
  Map? fare;
  String? fareError;
  bool busy = false;
  int _req = 0;

  // GPS: posisi HP dipakai langsung sebagai titik jemput
  GpsState gps = GpsState.checking;
  String gpsError = '';
  bool locating = false, askedOnce = false;

  AppConfig get cfg => app.config!;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    detect();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) detect(); // kembali dari pengaturan GPS
  }

  Future<void> detect() async {
    if (locating) return;
    setState(() => locating = true);
    var st = await gpsStatus();
    if (st == GpsState.denied && !askedOnce) {
      askedOnce = true;
      await Geolocator.requestPermission();
      st = await gpsStatus();
    }
    if (!mounted) return;
    if (st != GpsState.ok) {
      setState(() {
        gps = st;
        locating = false;
      });
      return;
    }
    try {
      final p = await currentPosition();
      final me0 = LatLng(p.latitude, p.longitude);
      Loc? best;
      var bm = double.infinity;
      for (final l in cfg.locations) {
        final m = const Distance().as(LengthUnit.Meter, me0, l.point);
        if (m < bm) {
          bm = m;
          best = l;
        }
      }
      if (!mounted) return;
      setState(() {
        gps = GpsState.ok;
        locating = false;
        me = me0;
        meAddr = best != null && bm <= 1500 ? 'Lokasi saya (dekat ${best.name})' : 'Lokasi saya (GPS)';
      });
      estimate();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        gps = GpsState.error;
        gpsError = errText(e);
        locating = false;
      });
    }
  }

  Widget gpsBanner() {
    String msg;
    String? action;
    VoidCallback? onAction;
    switch (gps) {
      case GpsState.serviceOff:
        msg = 'GPS kamu mati. Hidupkan GPS (lokasi) dulu agar titik jemput sesuai posisimu dan kamu bisa memesan.';
        action = 'Hidupkan GPS';
        onAction = () => Geolocator.openLocationSettings();
        break;
      case GpsState.denied:
        msg = 'Izin lokasi dibutuhkan untuk memesan.';
        action = 'Izinkan lokasi';
        onAction = () async {
          await Geolocator.requestPermission();
          detect();
        };
        break;
      case GpsState.deniedForever:
        msg = 'Izin lokasi ditolak permanen. Aktifkan di pengaturan aplikasi agar bisa memesan.';
        action = 'Buka pengaturan';
        onAction = () => Geolocator.openAppSettings();
        break;
      case GpsState.error:
        msg = gpsError;
        action = 'Coba lagi';
        onAction = detect;
        break;
      default:
        msg = 'Mencari lokasi GPS…';
    }
    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: Panel(
        color: gps == GpsState.checking ? const Color(0xFFEAF2EE) : const Color(0xFFFDECEA),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(gps == GpsState.checking ? Icons.gps_not_fixed : Icons.location_off, color: gps == GpsState.checking ? brand : coral),
            const SizedBox(width: 10),
            Expanded(child: Text(msg, style: const TextStyle(fontWeight: FontWeight.w600))),
          ]),
          if (action != null) ...[
            const SizedBox(height: 10),
            FilledButton(style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(44)), onPressed: onAction, child: Text(action)),
          ],
        ]),
      ),
    );
  }

  Future<void> pick() async {
    final l = await showModalBottomSheet<Loc>(
      context: context,
      isScrollControlled: true,
      builder: (c) => const _LocPicker(title: 'Pilih tujuan'),
    );
    if (l == null) return;
    setState(() => to = l);
    estimate();
  }

  Map<String, dynamic> get _pickupJson => {'lat': me!.latitude, 'lng': me!.longitude, 'address': meAddr};

  Future<void> estimate() async {
    final svc = cfg.ride;
    if (me == null || to == null || svc == null) return;
    final my = ++_req;
    setState(() {
      fare = null;
      fareError = null;
    });
    try {
      final r = await app.api.post('/fare', {'service': svc.key, 'pickup': _pickupJson, 'dropoff_id': to!.id}) as Map;
      if (mounted && my == _req) setState(() => fare = r);
    } catch (e) {
      if (mounted && my == _req) setState(() => fareError = errText(e));
    }
  }

  Future<void> order() async {
    final svc = cfg.ride!;
    if (await gpsStatus() != GpsState.ok) {
      detect();
      if (mounted) toast(context, 'Hidupkan GPS dan izinkan lokasi dulu untuk memesan', error: true);
      return;
    }
    setState(() => busy = true);
    final ok = await guard(context, () async {
      // ambil posisi terbaru tepat sebelum memesan
      final p = await currentPosition();
      me = LatLng(p.latitude, p.longitude);
      final r = await app.api.post('/orders', {'service': svc.key, 'pickup': _pickupJson, 'dropoff_id': to!.id, 'payment': payment, 'notes': notes.text.trim()}) as Map;
      await app.refreshMe();
      widget.onCreated(r['id'].toString());
    });
    if (mounted) setState(() => busy = false);
    if (ok && mounted) {
      to = null;
      fare = null;
      notes.clear();
    }
  }

  @override
  Widget build(BuildContext context) {
    final u = app.user!;
    final svc = cfg.ride;
    final ready = me != null && to != null && fare != null && u.hasAvatar && gps == GpsState.ok && !busy;
    return ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
      Text('Halo, ${u.name.split(' ').first}!', style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: ink)),
      const Text('Mau ke mana hari ini? Jemputan dari lokasimu, pilih tujuan di kampus.', style: TextStyle(color: mute)),
      if (svc == null) const Padding(padding: EdgeInsets.only(top: 16), child: Panel(child: Text('Layanan ojek motor sedang tidak tersedia.'))),
      if (!u.hasAvatar)
        const Padding(padding: EdgeInsets.only(top: 14), child: Panel(color: Color(0xFFFFF4DD), child: Row(children: [Icon(Icons.info_outline, color: sun), SizedBox(width: 10), Expanded(child: Text('Unggah foto profil di tab Akun sebelum memesan.'))]))),
      if (gps != GpsState.ok) gpsBanner(),
      const SizedBox(height: 16),
      Panel(
        padding: const EdgeInsets.all(8),
        child: Column(children: [
          _GpsTile(address: me == null ? null : meAddr, busy: locating, onRefresh: locating ? null : detect),
          const SizedBox(height: 4),
          _PointTile(label: 'Tujuan', loc: to, color: coral, onTap: pick),
        ]),
      ),
      if (me != null && to != null) ...[
        const SizedBox(height: 14),
        CampusMap(
          center: cfg.center,
          height: 190,
          pins: [Pin(me!, brand, Icons.my_location), Pin(to!.point, coral, Icons.flag)],
          line: [me!, to!.point],
        ),
      ],
      Section('Metode bayar', Row(children: [
        Expanded(child: _PayChoice('Tunai', Icons.payments_outlined, payment == 'cash', () => setState(() => payment = 'cash'))),
        const SizedBox(width: 10),
        Expanded(child: _PayChoice('QRIS', Icons.qr_code_2, payment == 'qris', cfg.qrisAvailable ? () => setState(() => payment = 'qris') : null)),
      ])),
      if (!cfg.qrisAvailable) const Padding(padding: EdgeInsets.only(top: 6), child: Text('QRIS belum tersedia (belum ada driver dengan QRIS).', style: TextStyle(fontSize: 12, color: mute))),
      const SizedBox(height: 14),
      TextField(controller: notes, maxLength: 300, decoration: const InputDecoration(labelText: 'Catatan untuk driver (opsional)')),
      const SizedBox(height: 4),
      if (fareError != null) Panel(color: const Color(0xFFFDECEA), child: Text(fareError!)),
      if (fare != null)
        Panel(
          child: Row(children: [
            const Icon(Icons.route, color: brand),
            const SizedBox(width: 10),
            Expanded(child: Text('${(fare!['distance_km'] as num).toStringAsFixed(1)} km  •  ${fare!['drivers_nearby']} driver di sekitar jemputan', style: const TextStyle(color: mute))),
            Text(rp(fare!['fare'] as num), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: brand)),
          ]),
        ),
      const SizedBox(height: 14),
      FilledButton(onPressed: ready ? order : null, child: busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white)) : const Text('Pesan sekarang')),
    ]);
  }
}

class _PointTile extends StatelessWidget {
  final String label;
  final Loc? loc;
  final Color color;
  final VoidCallback onTap;
  const _PointTile({required this.label, required this.loc, required this.color, required this.onTap});
  @override
  Widget build(BuildContext context) => InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(8),
          child: Row(children: [
            if (loc != null) LocPhoto(loc!, width: 52, height: 52, radius: 12) else Container(width: 52, height: 52, decoration: BoxDecoration(color: alpha(color, .12), borderRadius: BorderRadius.circular(12)), child: Icon(Icons.place, color: color)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(label, style: const TextStyle(color: mute, fontSize: 12)),
                Text(loc?.name ?? 'Pilih lokasi', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16, color: loc == null ? mute : ink), overflow: TextOverflow.ellipsis),
              ]),
            ),
            const Icon(Icons.chevron_right, color: mute),
          ]),
        ),
      );
}

class _GpsTile extends StatelessWidget {
  final String? address;
  final bool busy;
  final VoidCallback? onRefresh;
  const _GpsTile({required this.address, required this.busy, required this.onRefresh});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.all(8),
        child: Row(children: [
          Container(width: 52, height: 52, decoration: BoxDecoration(color: alpha(brand, .12), borderRadius: BorderRadius.circular(12)), child: const Icon(Icons.my_location, color: brand)),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Titik jemput (GPS kamu)', style: TextStyle(color: mute, fontSize: 12)),
              Text(address ?? (busy ? 'Mencari lokasi…' : 'Lokasi belum ditemukan'), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15), maxLines: 2, overflow: TextOverflow.ellipsis),
            ]),
          ),
          IconButton(tooltip: 'Perbarui lokasi', icon: busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5)) : const Icon(Icons.refresh), onPressed: onRefresh),
        ]),
      );
}

class _PayChoice extends StatelessWidget {
  final String label;
  final IconData icon;
  final bool selected;
  final VoidCallback? onTap;
  const _PayChoice(this.label, this.icon, this.selected, this.onTap);
  @override
  Widget build(BuildContext context) => Opacity(
        opacity: onTap == null ? .45 : 1,
        child: Panel(
          onTap: onTap,
          color: selected ? alpha(brand, .1) : Colors.white,
          child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [Icon(icon, color: selected ? brand : mute), const SizedBox(width: 8), Text(label, style: TextStyle(fontWeight: FontWeight.w700, color: selected ? brand : ink))]),
        ),
      );
}

/// Daftar titik tetap kampus (dari admin) dengan foto. Pelanggan tidak bisa memilih titik bebas.
class _LocPicker extends StatefulWidget {
  final String title;
  final String? exclude;
  const _LocPicker({required this.title, this.exclude});
  @override
  State<_LocPicker> createState() => _LocPickerState();
}

class _LocPickerState extends State<_LocPicker> {
  String q = '';
  @override
  Widget build(BuildContext context) {
    final all = app.config!.locations.where((l) => l.id != widget.exclude && l.name.toLowerCase().contains(q.toLowerCase())).toList();
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: .85,
      maxChildSize: .95,
      builder: (c, sc) => Column(children: [
        const SizedBox(height: 10),
        Text(widget.title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
        Padding(padding: const EdgeInsets.all(12), child: TextField(onChanged: (v) => setState(() => q = v), decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Cari gedung / lokasi'))),
        Expanded(
          child: all.isEmpty
              ? const Center(child: Text('Lokasi tidak ditemukan', style: TextStyle(color: mute)))
              : ListView.separated(
                  controller: sc,
                  padding: const EdgeInsets.fromLTRB(12, 0, 12, 20),
                  itemCount: all.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 8),
                  itemBuilder: (c, i) {
                    final l = all[i];
                    return Panel(
                      padding: const EdgeInsets.all(8),
                      onTap: () => Navigator.pop(context, l),
                      child: Row(children: [
                        LocPhoto(l, width: 84, height: 64, radius: 12),
                        const SizedBox(width: 12),
                        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(l.name, style: const TextStyle(fontWeight: FontWeight.w700)), Text(l.category, style: const TextStyle(color: mute, fontSize: 12))])),
                      ]),
                    );
                  },
                ),
        ),
      ]),
    );
  }
}

// ---------------------------------------------------------------- lacak

class TrackView extends StatefulWidget {
  final String orderId;
  final VoidCallback onClose;
  const TrackView({super.key, required this.orderId, required this.onClose});
  @override
  State<TrackView> createState() => _TrackViewState();
}

class _TrackViewState extends State<TrackView> {
  Order? o;
  String? error;
  Timer? t;
  int unread = 0;
  Map? qris;
  int stars = 5;
  final review = TextEditingController();
  bool busy = false;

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
      if (r.driver != null && r.active) {
        try {
          un = ((await app.api.get('/orders/${r.id}/chat/meta') as Map)['unread'] as num?)?.toInt() ?? 0;
        } catch (_) {}
      }
      if (r.status == 'payment' && qris == null) {
        try {
          qris = await app.api.get('/qris') as Map;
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

  Future<void> act(Future<void> Function() f) async {
    setState(() => busy = true);
    await guard(context, () async {
      await f();
      await load();
      await app.refreshMe();
    });
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final r = o;
    if (r == null) return Center(child: error != null ? Padding(padding: const EdgeInsets.all(24), child: Column(mainAxisSize: MainAxisSize.min, children: [Text(error!), TextButton(onPressed: widget.onClose, child: const Text('Tutup'))])) : const CircularProgressIndicator());
    final d = r.driver;
    final pins = <Pin>[Pin(r.pickup, brand, Icons.trip_origin), Pin(r.dropoff, coral, Icons.flag)];
    if (r.driverPos != null && r.active) pins.add(Pin(r.driverPos!, sun, Icons.two_wheeler));
    return ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
      Panel(
        color: r.status == 'cancelled' ? const Color(0xFFFDECEA) : alpha(brand, .1),
        child: Row(children: [
          if (r.status == 'searching') const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)) else Icon(r.status == 'cancelled' ? Icons.cancel : r.status == 'completed' ? Icons.check_circle : Icons.two_wheeler, color: r.status == 'cancelled' ? coral : brand),
          const SizedBox(width: 12),
          Expanded(child: Text(statusLabel[r.status] ?? r.status, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
          Text(r.code, style: const TextStyle(color: mute, fontSize: 12)),
        ]),
      ),
      const SizedBox(height: 12),
      CampusMap(center: app.config!.center, pins: pins, line: [r.pickup, r.dropoff], height: 250),
      const SizedBox(height: 12),
      Panel(
        child: Column(children: [
          _row(Icons.trip_origin, brand, 'Jemput', r.pickupName),
          const SizedBox(height: 8),
          _row(Icons.flag, coral, 'Tujuan', r.dropoffName),
          const Divider(height: 22),
          Row(children: [
            Text(r.payment == 'qris' ? 'Bayar QRIS' : 'Bayar tunai', style: const TextStyle(color: mute)),
            const Spacer(),
            Text(rp(r.fare), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18, color: brand)),
          ]),
        ]),
      ),
      if (d != null && r.active) ...[
        const SizedBox(height: 12),
        Panel(
          child: Row(children: [
            const CircleAvatar(backgroundColor: Color(0x1A0B7A5A), child: Icon(Icons.person, color: brand)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(d['name'].toString(), style: const TextStyle(fontWeight: FontWeight.w700)),
                Text('${(d['vehicle'] as Map?)?['model'] ?? ''} • ${(d['vehicle'] as Map?)?['plate'] ?? ''}', style: const TextStyle(color: mute, fontSize: 13)),
                Text('★ ${(d['rating'] as num).toStringAsFixed(1)}', style: const TextStyle(fontSize: 12)),
              ]),
            ),
            IconButton(icon: const Icon(Icons.call, color: brand), onPressed: () => callPhone(d['phone']?.toString() ?? '')),
            Badge(
              isLabelVisible: unread > 0,
              label: Text('$unread'),
              child: IconButton(
                icon: const Icon(Icons.chat_bubble, color: brand),
                onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ChatScreen(orderId: r.id, title: d['name'].toString()))),
              ),
            ),
          ]),
        ),
      ],
      if (r.status == 'payment') ...[
        const SizedBox(height: 12),
        Panel(
          child: Column(children: [
            const Text('Scan QRIS driver untuk membayar', style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 10),
            if (decodeDataUrl(qris?['image']?.toString()) != null) Image.memory(decodeDataUrl(qris!['image'].toString())!, height: 260) else const Text('Memuat QRIS…', style: TextStyle(color: mute)),
            const SizedBox(height: 6),
            Text(rp(r.fare), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: brand)),
            const SizedBox(height: 10),
            r.paidByCustomer
                ? const Chip2('Sudah kamu nyatakan — menunggu driver konfirmasi', brand)
                : FilledButton(onPressed: busy ? null : () => act(() async => app.api.post('/orders/${r.id}/paid')), child: const Text('Saya sudah bayar')),
          ]),
        ),
      ],
      if (r.status == 'completed') ...[
        const SizedBox(height: 12),
        Panel(
          child: Column(children: [
            Text(r.rating > 0 ? 'Terima kasih atas penilaianmu' : 'Beri nilai untuk driver', style: const TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            Stars(r.rating > 0 ? r.rating : stars, onChanged: r.rating > 0 ? null : (v) => setState(() => stars = v)),
            if (r.rating == 0) ...[
              const SizedBox(height: 8),
              TextField(controller: review, maxLength: 300, decoration: const InputDecoration(hintText: 'Ulasan (opsional)')),
              FilledButton(onPressed: busy ? null : () => act(() async => app.api.post('/orders/${r.id}/rate', {'rating': stars, 'review': review.text.trim()})), child: const Text('Kirim penilaian')),
            ],
          ]),
        ),
      ],
      if (r.status == 'cancelled' && r.cancelReason.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 10), child: Text('Alasan: ${r.cancelReason}', style: const TextStyle(color: mute))),
      const SizedBox(height: 14),
      if (['searching', 'accepted', 'arrived'].contains(r.status))
        OutlinedButton(
          style: OutlinedButton.styleFrom(foregroundColor: coral),
          onPressed: busy ? null : () async {
            final ok = await showDialog<bool>(context: context, builder: (c) => AlertDialog(title: const Text('Batalkan pesanan?'), actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Tidak')), TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Ya, batalkan'))]));
            if (ok == true) act(() async => app.api.post('/orders/${r.id}/cancel', {'reason': 'Dibatalkan oleh pelanggan'}));
          },
          child: const Text('Batalkan pesanan'),
        ),
      if (!r.active) FilledButton(onPressed: widget.onClose, child: const Text('Selesai')),
    ]);
  }

  Widget _row(IconData i, Color c, String l, String v) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(i, color: c, size: 20),
        const SizedBox(width: 10),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(l, style: const TextStyle(color: mute, fontSize: 12)), Text(v, style: const TextStyle(fontWeight: FontWeight.w700))])),
      ]);
}

// ---------------------------------------------------------------- riwayat

class HistoryView extends StatefulWidget {
  const HistoryView({super.key});
  @override
  State<HistoryView> createState() => _HistoryViewState();
}

class _HistoryViewState extends State<HistoryView> {
  List<Order>? list;
  String? error;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final r = await app.api.get('/orders') as List;
      if (!mounted) return;
      setState(() {
        list = r.map((e) => Order(e as Map)).toList();
        error = null;
      });
    } catch (e) {
      if (mounted) setState(() => error = errText(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (error != null) return Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(error!)));
    if (list == null) return const Center(child: CircularProgressIndicator());
    return RefreshIndicator(
      onRefresh: load,
      child: list!.isEmpty
          ? ListView(children: const [SizedBox(height: 120), Center(child: Text('Belum ada perjalanan', style: TextStyle(color: mute)))])
          : ListView.separated(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
              itemCount: list!.length,
              separatorBuilder: (_, __) => const SizedBox(height: 8),
              itemBuilder: (c, i) {
                final r = list![i];
                final done = r.status == 'completed';
                return Panel(
                  child: Row(children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${r.pickupName} → ${r.dropoffName}', style: const TextStyle(fontWeight: FontWeight.w700), maxLines: 2, overflow: TextOverflow.ellipsis),
                        const SizedBox(height: 4),
                        Text(r.createdAt == null ? '' : '${r.createdAt!.day}/${r.createdAt!.month}/${r.createdAt!.year} ${r.createdAt!.hour.toString().padLeft(2, '0')}:${r.createdAt!.minute.toString().padLeft(2, '0')}', style: const TextStyle(color: mute, fontSize: 12)),
                      ]),
                    ),
                    const SizedBox(width: 10),
                    Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                      Text(rp(r.fare), style: const TextStyle(fontWeight: FontWeight.w800)),
                      Chip2(statusLabel[r.status] ?? r.status, done ? brand : r.status == 'cancelled' ? coral : sun),
                    ]),
                  ]),
                );
              },
            ),
    );
  }
}
