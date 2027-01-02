import 'dart:async';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../state.dart';
import '../util.dart';
import '../widgets.dart';

/// Chat per pesanan (teks & foto). Server menghapus chat saat pesanan selesai.
class ChatScreen extends StatefulWidget {
  final String orderId;
  final String title;
  const ChatScreen({super.key, required this.orderId, required this.title});
  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  List<Map> msgs = [];
  Timer? t;
  final text = TextEditingController();
  final scroll = ScrollController();
  String? error;
  bool sending = false;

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
      final r = await app.api.get('/orders/${widget.orderId}/chat') as Map;
      final list = ((r['messages'] as List?) ?? []).map((e) => e as Map).toList();
      if (!mounted) return;
      final grew = list.length != msgs.length;
      setState(() {
        msgs = list;
        error = null;
      });
      if (grew) {
        app.api.post('/orders/${widget.orderId}/chat/read').catchError((_) {});
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (scroll.hasClients) scroll.jumpTo(scroll.position.maxScrollExtent);
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = 'Chat tidak tersedia (pesanan mungkin sudah berakhir).');
    }
  }

  Future<void> send(Map<String, dynamic> body) async {
    setState(() => sending = true);
    await guard(context, () async {
      await app.api.post('/orders/${widget.orderId}/chat', body);
      await load();
    });
    if (mounted) setState(() => sending = false);
  }

  @override
  Widget build(BuildContext context) {
    final me = app.user!.id;
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      body: Column(children: [
        if (error != null) Container(width: double.infinity, color: const Color(0xFFFFF4DD), padding: const EdgeInsets.all(10), child: Text(error!, style: const TextStyle(fontSize: 13))),
        Expanded(
          child: ListView.builder(
            controller: scroll,
            padding: const EdgeInsets.all(12),
            itemCount: msgs.length,
            itemBuilder: (c, i) {
              final m = msgs[i];
              final mine = m['from'] == me;
              final bytes = m['kind'] == 'image' ? decodeDataUrl(m['image']?.toString()) : null;
              return Align(
                alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                child: Container(
                  margin: const EdgeInsets.symmetric(vertical: 3),
                  padding: const EdgeInsets.all(10),
                  constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * .75),
                  decoration: BoxDecoration(color: mine ? brand : Colors.white, borderRadius: BorderRadius.circular(14)),
                  child: bytes != null
                      ? GestureDetector(
                          onTap: () => showDialog(context: context, builder: (_) => Dialog(child: InteractiveViewer(child: Image.memory(bytes)))),
                          child: ClipRRect(borderRadius: BorderRadius.circular(8), child: Image.memory(bytes, width: 200, fit: BoxFit.cover)))
                      : Text(m['text']?.toString() ?? '', style: TextStyle(color: mine ? Colors.white : ink)),
                ),
              );
            },
          ),
        ),
        SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(8, 4, 8, 8),
            child: Row(children: [
              IconButton(
                icon: const Icon(Icons.photo_camera),
                onPressed: sending ? null : () async {
                  await guard(context, () async {
                    final img = await pickImage(ImageSource.camera, maxSide: 800);
                    if (img != null) await send({'kind': 'image', 'image': img});
                  });
                },
              ),
              IconButton(
                icon: const Icon(Icons.photo_library_outlined),
                onPressed: sending ? null : () async {
                  await guard(context, () async {
                    final img = await pickImage(ImageSource.gallery, maxSide: 800);
                    if (img != null) await send({'kind': 'image', 'image': img});
                  });
                },
              ),
              Expanded(child: TextField(controller: text, maxLength: 500, buildCounter: (_, {required currentLength, required isFocused, maxLength}) => null, decoration: const InputDecoration(hintText: 'Tulis pesan…', contentPadding: EdgeInsets.symmetric(horizontal: 14, vertical: 10)))),
              IconButton(
                icon: const Icon(Icons.send_rounded, color: brand),
                onPressed: sending
                    ? null
                    : () {
                        final v = text.text.trim();
                        if (v.isEmpty) return;
                        text.clear();
                        send({'kind': 'text', 'text': v});
                      },
              ),
            ]),
          ),
        ),
      ]),
    );
  }
}
