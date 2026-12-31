/// Traveler-facing cover descriptions. Staging probe text and truncated
/// place names are treated as missing so accessibility falls back to the
/// published destination or place name.
String? usableCoverAlt(String? raw) {
  final alt = raw?.trim();
  if (alt == null || alt.isEmpty) return null;
  final lower = alt.toLowerCase();
  if (lower.contains('staging probe')) return null;
  if (lower == 'bangok' || lower == 'koh') return null;
  return alt;
}
