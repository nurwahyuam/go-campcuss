import 'package:latlong2/latlong.dart';

double _d(dynamic v) => v is num ? v.toDouble() : 0;
int _i(dynamic v) => v is num ? v.toInt() : 0;
String _s(dynamic v) => v == null ? '' : v.toString();

class Loc {
  final String id, name, category;
  final double lat, lng;
  final bool hasImage;
  Loc(Map j)
      : id = _s(j['id']),
        name = _s(j['name']),
        category = _s(j['category']),
        lat = _d(j['lat']),
        lng = _d(j['lng']),
        hasImage = j['has_image'] == true;
  LatLng get point => LatLng(lat, lng);
}

class Service {
  final String key, name, vehicle;
  final int base, perKm, min;
  Service(Map j)
      : key = _s(j['key']),
        name = _s(j['name']),
        vehicle = _s(j['vehicle']),
        base = _i(j['base']),
        perKm = _i(j['per_km']),
        min = _i(j['min']);
}

class AppConfig {
  final String campusName;
  final LatLng center;
  final List<Service> services;
  final List<Loc> locations;
  final bool qrisAvailable;
  final int feePct;
  AppConfig(Map j)
      : campusName = _s(j['campus_name']),
        center = LatLng(_d((j['center'] as Map?)?['lat']), _d((j['center'] as Map?)?['lng'])),
        services = ((j['services'] as List?) ?? []).map((e) => Service(e as Map)).toList(),
        locations = ((j['locations'] as List?) ?? []).map((e) => Loc(e as Map)).toList(),
        qrisAvailable = j['qris_available'] == true,
        feePct = _i(j['fee_pct']);

  /// Aplikasi mobile hanya melayani ojek motor penumpang: layanan "ride", atau layanan motor pertama.
  Service? get ride {
    for (final s in services) {
      if (s.key == 'ride') return s;
    }
    for (final s in services) {
      if (s.vehicle == 'motor') return s;
    }
    return null;
  }
}

class User {
  final Map j;
  User(this.j);
  String get id => _s(j['id']);
  String get name => _s(j['name']);
  String get email => _s(j['email']);
  String get phone => _s(j['phone']);
  String get role => _s(j['role']);
  String get status => _s(j['status']);
  bool get online => j['online'] == true;
  String get activeOrder => _s(j['active_order']);
  bool get hasAvatar => j['has_avatar'] == true;
  String get avatar => _s(j['avatar']);
  double get rating => _d(j['rating']);
  int get ratingCount => _i(j['rating_count']);
  int get dues => _i(j['dues']);
  bool get overdue => j['overdue'] == true;
  bool get profileComplete => j['profile_complete'] == true;
  String get simLabel => _s(j['sim_label']).isEmpty ? 'SIM C' : _s(j['sim_label']);
  Map get docStates => (j['doc_states'] as Map?) ?? {};
  Map? get vehicle => j['vehicle'] as Map?;
}

class Order {
  final Map j;
  Order(this.j);
  String get id => _s(j['id']);
  String get code => _s(j['code']);
  String get status => _s(j['status']);
  String get payment => _s(j['payment']);
  int get fare => _i(j['fare']);
  int get earning => _i(j['driver_earning']);
  double get distanceKm => _d(j['distance_km']);
  int get durationMin => _i(j['duration_min']);
  String get notes => _s(j['notes']);
  int get rating => _i(j['rating']);
  String get cancelReason => _s(j['cancel_reason']);
  String get cancelledBy => _s(j['cancelled_by']);
  bool get paidByCustomer => j['paid_at'] != null;
  DateTime? get createdAt => DateTime.tryParse(_s(j['created_at']))?.toLocal();
  Map get _pickup => (j['pickup'] as Map?) ?? {};
  Map get _dropoff => (j['dropoff'] as Map?) ?? {};
  String get pickupName => _s(_pickup['address']);
  String get dropoffName => _s(_dropoff['address']);
  LatLng get pickup => LatLng(_d(_pickup['lat']), _d(_pickup['lng']));
  LatLng get dropoff => LatLng(_d(_dropoff['lat']), _d(_dropoff['lng']));
  Map? get driver => j['driver'] as Map?;
  Map? get customer => j['customer'] as Map?;
  LatLng? get driverPos {
    final d = driver;
    if (d == null) return null;
    final la = _d(d['lat']), ln = _d(d['lng']);
    if (la == 0 && ln == 0) return null;
    return LatLng(la, ln);
  }

  double? get pickupDistanceKm => j['pickup_distance_km'] is num ? (j['pickup_distance_km'] as num).toDouble() : null;
  bool get active => const ['searching', 'accepted', 'arrived', 'ongoing', 'payment'].contains(status);
}

const statusLabel = {
  'searching': 'Mencari driver',
  'accepted': 'Driver menuju jemputan',
  'arrived': 'Driver sudah tiba',
  'ongoing': 'Dalam perjalanan',
  'payment': 'Menunggu pembayaran QRIS',
  'completed': 'Selesai',
  'cancelled': 'Dibatalkan',
};
