import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image/image.dart' as img;
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';

/// 12500 -> "Rp12.500"
String rp(num v) {
  final s = v.round().abs().toString();
  final b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write('.');
    b.write(s[i]);
  }
  return '${v < 0 ? '-' : ''}Rp$b';
}

Color alpha(Color c, double o) => c.withAlpha((o * 255).round());

Uint8List? decodeDataUrl(String? d) {
  if (d == null || d.isEmpty) return null;
  final i = d.indexOf('base64,');
  if (i < 0) return null;
  try {
    return base64Decode(d.substring(i + 7));
  } catch (_) {
    return null;
  }
}

class _ShrinkJob {
  final Uint8List bytes;
  final List<int> sides;
  _ShrinkJob(this.bytes, this.sides);
}

/// Mengecilkan gambar sampai <= 280 KB (batas server 300 KB) dan mengembalikan data URL JPEG.
String? _shrink(_ShrinkJob job) {
  var im = img.decodeImage(job.bytes);
  if (im == null) return null;
  im = img.bakeOrientation(im);
  for (final side in job.sides) {
    final r = im.width >= im.height
        ? (im.width > side ? img.copyResize(im, width: side) : im)
        : (im.height > side ? img.copyResize(im, height: side) : im);
    for (final q in const [80, 65, 50, 38]) {
      final out = img.encodeJpg(r, quality: q);
      if (out.length <= 280 * 1024) return 'data:image/jpeg;base64,${base64Encode(out)}';
    }
  }
  return null;
}

/// Ambil foto dari kamera/galeri, kecilkan, kembalikan sebagai data URL. null = dibatalkan.
Future<String?> pickImage(ImageSource src, {bool front = false, int maxSide = 900}) async {
  final f = await ImagePicker().pickImage(
    source: src,
    maxWidth: 1800,
    imageQuality: 90,
    preferredCameraDevice: front ? CameraDevice.front : CameraDevice.rear,
  );
  if (f == null) return null;
  final bytes = await f.readAsBytes();
  final sides = [maxSide, (maxSide * .8).round(), (maxSide * .6).round(), (maxSide * .45).round()];
  final out = await compute(_shrink, _ShrinkJob(bytes, sides));
  if (out == null) throw ApiError('Gambar tidak bisa diproses. Coba foto lain.');
  return out;
}

/// Bottom sheet: pilih kamera atau galeri.
Future<String?> pickImageSheet(BuildContext context, {bool front = false, int maxSide = 900}) async {
  final src = await showModalBottomSheet<ImageSource>(
    context: context,
    builder: (c) => SafeArea(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(leading: const Icon(Icons.photo_camera), title: const Text('Ambil foto (kamera)'), onTap: () => Navigator.pop(c, ImageSource.camera)),
        ListTile(leading: const Icon(Icons.photo_library), title: const Text('Pilih dari galeri'), onTap: () => Navigator.pop(c, ImageSource.gallery)),
      ]),
    ),
  );
  if (src == null) return null;
  return pickImage(src, front: front, maxSide: maxSide);
}

enum GpsState { checking, ok, serviceOff, denied, deniedForever, error }

/// Status GPS tanpa memunculkan dialog izin.
Future<GpsState> gpsStatus() async {
  if (!await Geolocator.isLocationServiceEnabled()) return GpsState.serviceOff;
  final p = await Geolocator.checkPermission();
  if (p == LocationPermission.deniedForever) return GpsState.deniedForever;
  if (p == LocationPermission.denied) return GpsState.denied;
  return GpsState.ok;
}

/// Posisi GPS saat ini, atau ApiError dengan pesan yang bisa ditindaklanjuti.
Future<Position> currentPosition() async {
  if (!await Geolocator.isLocationServiceEnabled()) {
    throw ApiError('GPS mati. Aktifkan lokasi di pengaturan perangkat.');
  }
  var p = await Geolocator.checkPermission();
  if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
  if (p == LocationPermission.denied || p == LocationPermission.deniedForever) {
    throw ApiError('Izin lokasi ditolak. Izinkan lokasi untuk aplikasi ini di pengaturan perangkat.');
  }
  return Geolocator.getCurrentPosition(desiredAccuracy: LocationAccuracy.high, timeLimit: const Duration(seconds: 12));
}

Future<void> callPhone(String phone) async {
  if (phone.isEmpty) return;
  await launchUrl(Uri(scheme: 'tel', path: phone));
}

void toast(BuildContext c, String msg, {bool error = false}) {
  ScaffoldMessenger.of(c)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(msg), backgroundColor: error ? const Color(0xFFC0392B) : null, behavior: SnackBarBehavior.floating));
}

/// Jalankan aksi async dengan penanganan error -> toast. Mengembalikan true bila sukses.
Future<bool> guard(BuildContext c, Future<void> Function() f) async {
  try {
    await f();
    return true;
  } catch (e) {
    if (c.mounted) toast(c, errText(e), error: true);
    return false;
  }
}
