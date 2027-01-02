import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';

import 'models.dart';
import 'state.dart';
import 'util.dart';

const brand = Color(0xFF0B7A5A);
const sun = Color(0xFFF5A623);
const coral = Color(0xFFD9534F);
const ink = Color(0xFF14231D);
const mute = Color(0xFF6B7A73);
const paper = Color(0xFFF4F7F5);

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(seedColor: brand, primary: brand);
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: paper,
    appBarTheme: const AppBarTheme(backgroundColor: paper, foregroundColor: ink, elevation: 0, centerTitle: false),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
    ),
  );
}

/// Kartu putih bersudut bulat (pengganti Card agar tidak bergantung versi tema Flutter).
class Panel extends StatelessWidget {
  final Widget child;
  final EdgeInsets padding;
  final VoidCallback? onTap;
  final Color? color;
  const Panel({super.key, required this.child, this.padding = const EdgeInsets.all(14), this.onTap, this.color});
  @override
  Widget build(BuildContext context) => Material(
        color: color ?? Colors.white,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: onTap,
          child: Container(
            padding: padding,
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(18), border: Border.all(color: alpha(ink, .08))),
            child: child,
          ),
        ),
      );
}

class Section extends StatelessWidget {
  final String title;
  final Widget child;
  const Section(this.title, this.child, {super.key});
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(padding: const EdgeInsets.fromLTRB(4, 18, 4, 8), child: Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15, color: ink))),
        child,
      ]);
}

class Chip2 extends StatelessWidget {
  final String text;
  final Color color;
  const Chip2(this.text, this.color, {super.key});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(color: alpha(color, .13), borderRadius: BorderRadius.circular(99)),
        child: Text(text, style: TextStyle(color: color, fontWeight: FontWeight.w700, fontSize: 12)),
      );
}

/// Foto gedung kampus dari server; jika belum ada foto, tampilkan ikon kategori.
class LocPhoto extends StatelessWidget {
  final Loc loc;
  final double? width, height;
  final double radius;
  const LocPhoto(this.loc, {super.key, this.width, this.height, this.radius = 14});
  @override
  Widget build(BuildContext context) {
    final ph = Container(
      width: width,
      height: height,
      color: alpha(brand, .1),
      alignment: Alignment.center,
      child: const Icon(Icons.apartment_rounded, color: brand, size: 30),
    );
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: loc.hasImage
          ? Image.network(app.api.locationImage(loc.id), width: width, height: height, fit: BoxFit.cover, errorBuilder: (_, __, ___) => ph)
          : ph,
    );
  }
}

class Avatar extends StatelessWidget {
  final String dataUrl;
  final String name;
  final double size;
  const Avatar({super.key, required this.dataUrl, required this.name, this.size = 48});
  @override
  Widget build(BuildContext context) {
    final b = decodeDataUrl(dataUrl);
    return CircleAvatar(
      radius: size / 2,
      backgroundColor: alpha(brand, .15),
      backgroundImage: b != null ? MemoryImage(b) : null,
      child: b == null ? Text(name.isEmpty ? '?' : name[0].toUpperCase(), style: const TextStyle(color: brand, fontWeight: FontWeight.w800)) : null,
    );
  }
}

class Pin {
  final LatLng at;
  final Color color;
  final IconData icon;
  const Pin(this.at, this.color, this.icon);
}

/// Peta OpenStreetMap dengan pin dan garis lurus antartitik. Otomatis memusatkan semua titik.
class CampusMap extends StatefulWidget {
  final LatLng center;
  final List<Pin> pins;
  final List<LatLng> line;
  final double height;
  const CampusMap({super.key, required this.center, required this.pins, this.line = const [], this.height = 260});
  @override
  State<CampusMap> createState() => _CampusMapState();
}

class _CampusMapState extends State<CampusMap> {
  final ctrl = MapController();
  bool ready = false;

  List<LatLng> get _pts => widget.pins.map((p) => p.at).toList();

  void _fit() {
    if (!ready) return;
    final pts = _pts;
    if (pts.isEmpty) {
      ctrl.move(widget.center, 16);
    } else if (pts.length == 1) {
      ctrl.move(pts.first, 16);
    } else {
      ctrl.fitCamera(CameraFit.coordinates(coordinates: pts, padding: const EdgeInsets.all(48), maxZoom: 17));
    }
  }

  @override
  void didUpdateWidget(CampusMap old) {
    super.didUpdateWidget(old);
    // pusatkan ulang hanya bila jumlah pin atau titik tetapnya berubah (bukan tiap driver bergerak)
    final a = old.pins.where((p) => p.icon != Icons.two_wheeler).map((p) => '${p.at.latitude},${p.at.longitude}').join('|');
    final b = widget.pins.where((p) => p.icon != Icons.two_wheeler).map((p) => '${p.at.latitude},${p.at.longitude}').join('|');
    if (a != b || old.pins.length != widget.pins.length) WidgetsBinding.instance.addPostFrameCallback((_) => _fit());
  }

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(18),
      child: SizedBox(
        height: widget.height,
        child: Stack(children: [
          FlutterMap(
            mapController: ctrl,
            options: MapOptions(
              initialCenter: widget.center,
              initialZoom: 16,
              onMapReady: () {
                ready = true;
                _fit();
              },
            ),
            children: [
              TileLayer(urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', userAgentPackageName: 'id.campcuss.gocampcuss'),
              if (widget.line.length > 1) PolylineLayer(polylines: [Polyline(points: widget.line, strokeWidth: 4, color: alpha(brand, .8))]),
              MarkerLayer(markers: [
                for (final p in widget.pins)
                  Marker(
                    point: p.at,
                    width: 40,
                    height: 40,
                    child: Container(
                      decoration: BoxDecoration(color: p.color, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2.5), boxShadow: const [BoxShadow(blurRadius: 6, color: Colors.black26)]),
                      child: Icon(p.icon, color: Colors.white, size: 20),
                    ),
                  ),
              ]),
              const SimpleAttributionWidget(source: Text('© OpenStreetMap')),
            ],
          ),
          Positioned(
            right: 8,
            top: 8,
            child: Material(
              color: Colors.white,
              shape: const CircleBorder(),
              elevation: 2,
              child: IconButton(icon: const Icon(Icons.center_focus_strong, size: 20), tooltip: 'Pusatkan peta', onPressed: _fit),
            ),
          ),
        ]),
      ),
    );
  }
}

class Stars extends StatelessWidget {
  final int value;
  final ValueChanged<int>? onChanged;
  final double size;
  const Stars(this.value, {super.key, this.onChanged, this.size = 34});
  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        for (var i = 1; i <= 5; i++)
          GestureDetector(
            onTap: onChanged == null ? null : () => onChanged!(i),
            child: Icon(i <= value ? Icons.star_rounded : Icons.star_outline_rounded, color: sun, size: size),
          ),
      ]);
}
