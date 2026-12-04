import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/discover/destination_group.dart';
import 'package:helm_mobile/discover/destination_list_item.dart';

DestinationListItem _item(String slug, {String? nameEn, String? countryCode}) {
  return DestinationListItem(
    id: 'id-$slug',
    slug: slug,
    nameEn: nameEn ?? slug,
    countryCode: countryCode,
  );
}

void main() {
  test('buildDestinationGroupViews keeps only published members', () {
    final views = buildDestinationGroupViews([
      _item('istanbul', nameEn: 'Istanbul', countryCode: 'TR'),
      _item('ubud', nameEn: 'Ubud', countryCode: 'ID'),
      _item('tbilisi', nameEn: 'Tbilisi', countryCode: 'GE'),
    ]);

    expect(views.map((v) => v.id), ['turkiye', 'bali']);
    expect(views.first.members.single.slug, 'istanbul');
    expect(views.last.members.single.slug, 'ubud');
    expect(views.last.labelEn, 'Bali, Indonesia');
    expect(views.last.kind, DestinationGroupKind.region);
    expect(views.first.kind, DestinationGroupKind.country);
  });

  test('ungroupedDestinations excludes group members', () {
    final leftovers = ungroupedDestinations([
      _item('istanbul'),
      _item('ubud'),
      _item('tbilisi'),
    ]);
    expect(leftovers.map((e) => e.slug), ['tbilisi']);
  });

  test('search matches group label and member names', () {
    final bali = destinationGroupById('bali')!;
    expect(
      destinationGroupMatchesQuery(bali, 'Bali'),
      isTrue,
    );
    expect(
      destinationGroupMatchesQuery(
        bali,
        'ubud',
        publishedMembers: [_item('ubud', nameEn: 'Ubud')],
      ),
      isTrue,
    );
    expect(destinationGroupMatchesQuery(bali, 'paris'), isFalse);
  });

  test('Thailand groups only published areas and supports group search', () {
    final published = [
      _item('phuket', nameEn: 'Phuket', countryCode: 'TH'),
      _item('bangkok', nameEn: 'Bangkok', countryCode: 'TH'),
    ];
    final thailand = buildDestinationGroupViews(published).single;

    expect(thailand.labelEn, 'Thailand');
    expect(thailand.kind, DestinationGroupKind.country);
    expect(thailand.countryCode, 'TH');
    expect(thailand.members.map((item) => item.slug), ['bangkok', 'phuket']);
    expect(ungroupedDestinations(published), isEmpty);
    expect(destinationGroupMatchesQuery(thailand.definition, 'Thailand'), isTrue);
  });

  test('omits empty groups when no members are published', () {
    final views = buildDestinationGroupViews([_item('tbilisi')]);
    expect(views, isEmpty);
  });

  test('coverImageUrl prefers country cover over member destination cover', () {
    final views = buildDestinationGroupViews(
      [
        DestinationListItem(
          id: 'id-istanbul',
          slug: 'istanbul',
          nameEn: 'Istanbul',
          countryCode: 'TR',
          coverImageUrl: 'https://cdn.example.com/istanbul.jpg',
        ),
      ],
      countryCoverByCode: const {
        'TR': 'https://cdn.example.com/turkiye-cover.jpg',
      },
    );
    expect(views.single.coverImageUrl, 'https://cdn.example.com/turkiye-cover.jpg');
  });

  test('coverImageUrl falls back to first member cover when country cover missing', () {
    final views = buildDestinationGroupViews([
      DestinationListItem(
        id: 'id-istanbul',
        slug: 'istanbul',
        nameEn: 'Istanbul',
        countryCode: 'TR',
        coverImageUrl: 'https://cdn.example.com/istanbul.jpg',
      ),
    ]);
    expect(views.single.coverImageUrl, 'https://cdn.example.com/istanbul.jpg');
  });
}
