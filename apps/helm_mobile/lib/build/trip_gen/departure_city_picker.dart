import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../geo/country_names.dart';
import '../../theme/helm_tokens.dart';

/// Active geo city chosen as a verified departure market.
class DepartureCitySelection {
  const DepartureCitySelection({
    required this.id,
    required this.label,
    required this.countryCode,
    required this.nameEn,
  });

  final String id;
  final String label;
  final String countryCode;
  final String nameEn;
}

/// Searchable departure city field backed by [HelmApiClient.listGeoCities].
///
/// Search text and the selected city are separate: editing the query after a
/// selection clears that selection. Inactive catalog rows are filtered out
/// client-side so admin callers of the same API stay compatible.
class DepartureCityPicker extends StatefulWidget {
  const DepartureCityPicker({
    super.key,
    required this.apiClient,
    required this.onSelectionChanged,
    this.selectedId,
    this.savedAirportCode,
    this.selectedLabel,
    this.errorText,
    this.helperText =
        'Cairo is the primary Egypt-outbound market in this demo catalog.',
  });

  static const Key fieldKey = Key('trip-departure-city');
  static const Key resultsKey = Key('trip-departure-city-results');
  static const Key emptyKey = Key('trip-departure-city-empty');
  static const Key errorKey = Key('trip-departure-city-lookup-error');
  static const Key selectedKey = Key('trip-departure-city-selected');

  final HelmApiClient apiClient;
  final String? selectedId;
  final String? savedAirportCode;
  final String? selectedLabel;
  final String? errorText;
  final String helperText;
  final ValueChanged<DepartureCitySelection?> onSelectionChanged;

  @override
  State<DepartureCityPicker> createState() => _DepartureCityPickerState();
}

class _DepartureCityPickerState extends State<DepartureCityPicker> {
  late final TextEditingController _query;
  late final Map<Type, Action<Intent>> _optionActions;
  Timer? _debounce;
  List<GeoCityHit> _results = const [];
  Map<String, String> _countryNames = const {};
  bool _loading = false;
  String? _lookupError;
  int _requestId = 0;
  int _highlighted = 0;
  late String _committedQuery;

  static const Map<ShortcutActivator, Intent> _optionShortcuts =
      <ShortcutActivator, Intent>{
    SingleActivator(LogicalKeyboardKey.arrowUp):
        AutocompletePreviousOptionIntent(),
    SingleActivator(LogicalKeyboardKey.arrowDown):
        AutocompleteNextOptionIntent(),
    SingleActivator(LogicalKeyboardKey.enter): _CommitHighlightedIntent(),
  };

  bool get _hasSelection =>
      (widget.selectedId?.isNotEmpty ?? false) ||
      widget.savedAirportCode != null;

  bool get _optionsOpen => _results.isNotEmpty && !_hasSelection;

  @override
  void initState() {
    super.initState();
    _committedQuery =
        widget.selectedId == null ? (widget.selectedLabel ?? '') : '';
    _query = TextEditingController(text: _committedQuery);
    _query.addListener(_onQueryEdited);
    _optionActions = <Type, Action<Intent>>{
      AutocompletePreviousOptionIntent:
          _WhenEnabledAction<AutocompletePreviousOptionIntent>(
        onInvoke: (_) => _moveHighlight(-1),
        isEnabledCallback: () => _optionsOpen,
      ),
      AutocompleteNextOptionIntent:
          _WhenEnabledAction<AutocompleteNextOptionIntent>(
        onInvoke: (_) => _moveHighlight(1),
        isEnabledCallback: () => _optionsOpen,
      ),
      _CommitHighlightedIntent: _WhenEnabledAction<_CommitHighlightedIntent>(
        onInvoke: (_) {
          _commitHighlighted();
          return null;
        },
        isEnabledCallback: () => _optionsOpen,
      ),
    };
    unawaited(_loadCountryNames());
    if (!_hasSelection && _query.text.trim().isNotEmpty) {
      unawaited(_search(_query.text.trim()));
    }
  }

  @override
  void didUpdateWidget(DepartureCityPicker oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.selectedId != oldWidget.selectedId && _hasSelection) {
      // Keep search text independent once a city is selected.
      return;
    }
    final nextLabel = widget.selectedLabel ?? '';
    final oldLabel = oldWidget.selectedLabel ?? '';
    final selectionCleared = ((oldWidget.selectedId?.isNotEmpty ?? false) ||
            oldWidget.savedAirportCode != null) &&
        !_hasSelection;
    if (selectionCleared) {
      // An edit already updated the query. Do not wipe it when the id clears.
      return;
    }
    if (!_hasSelection &&
        widget.selectedLabel != oldWidget.selectedLabel &&
        (_query.text.isEmpty || _query.text == oldLabel) &&
        _query.text != nextLabel) {
      _committedQuery = nextLabel;
      _query.removeListener(_onQueryEdited);
      _query.text = nextLabel;
      _query.addListener(_onQueryEdited);
    }
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _query.removeListener(_onQueryEdited);
    _query.dispose();
    super.dispose();
  }

  Future<void> _loadCountryNames() async {
    final names = await loadCountryNameCache(widget.apiClient);
    if (!mounted) return;
    setState(() => _countryNames = names);
  }

  void _onQueryEdited() {
    final text = _query.text;
    if (text == _committedQuery) return;
    _committedQuery = text;
    if (_hasSelection) {
      widget.onSelectionChanged(null);
    }
    _debounce?.cancel();
    final trimmed = text.trim();
    if (trimmed.isEmpty) {
      _requestId++;
      setState(() {
        _results = const [];
        _highlighted = 0;
        _lookupError = null;
        _loading = false;
      });
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 280), () {
      unawaited(_search(trimmed));
    });
  }

  Object? _moveHighlight(int delta) {
    if (!_optionsOpen) return null;
    setState(() {
      final count = _results.length;
      _highlighted = (_highlighted + delta) % count;
      if (_highlighted < 0) _highlighted += count;
    });
    return null;
  }

  void _commitHighlighted() {
    if (!_optionsOpen) return;
    final index =
        _highlighted < 0 || _highlighted >= _results.length ? 0 : _highlighted;
    _select(_results[index]);
  }

  Future<void> _search(String q) async {
    final id = ++_requestId;
    setState(() {
      _loading = true;
      _lookupError = null;
    });
    try {
      final response = await widget.apiClient.listGeoCities(q: q);
      if (!mounted || id != _requestId || _hasSelection) return;
      if (q != _query.text.trim()) return;
      final hits = parseActiveGeoCities(response, _countryNames);
      final highlight =
          hits.isEmpty || _highlighted >= hits.length ? 0 : _highlighted;
      setState(() {
        _results = hits;
        _highlighted = highlight;
        _loading = false;
        _lookupError = null;
      });
    } catch (_) {
      if (!mounted || id != _requestId || _hasSelection) return;
      setState(() {
        _results = const [];
        _loading = false;
        _lookupError = 'Could not look up cities. Try again.';
      });
    }
  }

  void _select(GeoCityHit hit) {
    _debounce?.cancel();
    _requestId++;
    _query.removeListener(_onQueryEdited);
    _committedQuery = hit.nameEn;
    _query.value = TextEditingValue(
      text: hit.nameEn,
      selection: TextSelection.collapsed(offset: hit.nameEn.length),
    );
    _query.addListener(_onQueryEdited);
    setState(() {
      _results = const [];
      _highlighted = 0;
      _lookupError = null;
      _loading = false;
    });
    widget.onSelectionChanged(
      DepartureCitySelection(
        id: hit.id,
        label: hit.label,
        countryCode: hit.countryCode,
        nameEn: hit.nameEn,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final selected =
        _hasSelection && (widget.selectedLabel?.trim().isNotEmpty ?? false);
    return Shortcuts(
      shortcuts: _optionShortcuts,
      child: Actions(
        actions: _optionActions,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(
              key: DepartureCityPicker.fieldKey,
              controller: _query,
              onSubmitted: (_) => _commitHighlighted(),
              decoration: InputDecoration(
                labelText: 'Departure city',
                border: const OutlineInputBorder(),
                helperText: widget.helperText,
                errorText: widget.errorText,
                suffixIcon: _loading
                    ? const Padding(
                        padding: EdgeInsets.all(12),
                        child: SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        ),
                      )
                    : null,
              ),
            ),
            if (selected) ...[
              const SizedBox(height: HelmSpacing.sm),
              Text(
                'Selected: ${widget.selectedLabel}',
                key: DepartureCityPicker.selectedKey,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
            if (_lookupError != null) ...[
              const SizedBox(height: HelmSpacing.sm),
              Text(
                _lookupError!,
                key: DepartureCityPicker.errorKey,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ] else if (_query.text.trim().isNotEmpty &&
                !selected &&
                !_loading &&
                _results.isEmpty) ...[
              const SizedBox(height: HelmSpacing.sm),
              Text(
                'No matching active cities in the catalog.',
                key: DepartureCityPicker.emptyKey,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ] else if (_results.isNotEmpty && !selected) ...[
              const SizedBox(height: HelmSpacing.sm),
              TextFieldTapRegion(
                child: Material(
                  key: DepartureCityPicker.resultsKey,
                  color: Theme.of(context).colorScheme.surfaceContainerHighest,
                  borderRadius: BorderRadius.circular(HelmRadius.md),
                  child: Column(
                    children: [
                      for (var i = 0; i < _results.length; i++)
                        ListTile(
                          key: Key(
                              'trip-departure-city-option-${_results[i].id}'),
                          selected: i == _highlighted,
                          title: Text(_results[i].nameEn),
                          subtitle: Text(_results[i].countryLabel),
                          onTap: () => _select(_results[i]),
                        ),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _CommitHighlightedIntent extends Intent {
  const _CommitHighlightedIntent();
}

class _WhenEnabledAction<T extends Intent> extends CallbackAction<T> {
  _WhenEnabledAction({
    required super.onInvoke,
    required this.isEnabledCallback,
  });

  final bool Function() isEnabledCallback;

  @override
  bool isEnabled(T intent) => isEnabledCallback();

  @override
  bool consumesKey(T intent) => isEnabled(intent);
}

class GeoCityHit {
  const GeoCityHit({
    required this.id,
    required this.countryCode,
    required this.nameEn,
    required this.countryLabel,
    required this.label,
  });

  final String id;
  final String countryCode;
  final String nameEn;
  final String countryLabel;
  final String label;
}

/// Parses listGeoCities JSON and keeps active cities only.
List<GeoCityHit> parseActiveGeoCities(
  Map<String, dynamic> response,
  Map<String, String> countryNames,
) {
  final raw = response['items'];
  if (raw is! List) return const [];
  final out = <GeoCityHit>[];
  for (final entry in raw) {
    if (entry is! Map) continue;
    final map = Map<String, dynamic>.from(entry);
    final active = map['isActive'];
    if (active is bool && !active) continue;
    final id = (map['id'] as String?)?.trim();
    final nameEn = (map['nameEn'] as String?)?.trim();
    final countryCode =
        (map['countryCode'] as String?)?.trim().toUpperCase() ?? '';
    if (id == null || id.isEmpty || nameEn == null || nameEn.isEmpty) {
      continue;
    }
    final countryLabel = countryNames[countryCode] ??
        (countryCode.isEmpty ? 'Unknown' : countryCode);
    out.add(
      GeoCityHit(
        id: id,
        countryCode: countryCode,
        nameEn: nameEn,
        countryLabel: countryLabel,
        label: '$nameEn, $countryLabel',
      ),
    );
  }
  return out;
}
