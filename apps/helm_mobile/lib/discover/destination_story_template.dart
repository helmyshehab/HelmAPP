import 'package:flutter/material.dart';

import '../build/trip_gen/trip_preview_editorial.dart';
import '../theme/helm_directional_text.dart';
import '../theme/helm_tokens.dart';
import '../theme/helm_typography.dart';
import '../theme/helm_wrapping_text.dart';
import '../widgets/helm_editorial_row.dart';
import 'destination_story_model.dart';

/// Shared destination storytelling presentation.
///
/// Content comes only from [DestinationStoryModel]; no destination-specific
/// names, stories, image URLs, or layout branches live here.
class DestinationStoryTemplate extends StatelessWidget {
  const DestinationStoryTemplate({
    super.key,
    required this.model,
    this.onAreaTap,
    this.onInterestTap,
    this.onExplorePlaces,
    this.onBuildTrip,
    this.listKey,
  });

  final DestinationStoryModel model;
  final ValueChanged<DestinationStoryArea>? onAreaTap;
  final ValueChanged<DestinationStoryInterest>? onInterestTap;
  final VoidCallback? onExplorePlaces;
  final VoidCallback? onBuildTrip;
  final Key? listKey;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final bottomInset = MediaQuery.paddingOf(context).bottom;

    // Column (not ListView) so every section is built for semantics/tests even
    // when a tall cinematic hero pushes later blocks below the first viewport.
    return SingleChildScrollView(
      key: listKey ?? Key('destination-story-${model.storyKey}'),
      padding: EdgeInsets.fromLTRB(
        HelmSpacing.screen,
        HelmSpacing.md,
        HelmSpacing.screen,
        HelmSpacing.xl + bottomInset,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
        if (model.hasHero)
          _CinematicHero(
            imageUrl: model.heroImageUrl!.trim(),
            semanticLabel: model.heroImageAlt ?? model.titleEn,
          )
        else
          _CompactEditorialHeader(model: model),
        if (model.hasHero) ...[
          const SizedBox(height: HelmSpacing.lg),
          _TitleBlock(model: model),
        ],
        if (model.tagline != null) ...[
          const SizedBox(height: HelmSpacing.md),
          HelmDirectionalText(
            model.tagline!,
            key: Key('destination-story-tagline-${model.storyKey}'),
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.body,
              height: 1.45,
            ),
          ),
        ],
        if (model.introduction != null) ...[
          const SizedBox(height: HelmSpacing.sm),
          HelmDirectionalText(
            model.introduction!,
            key: Key('destination-story-intro-${model.storyKey}'),
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.5,
            ),
          ),
        ],
        if (model.hasAreas) ...[
          const SizedBox(height: HelmSpacing.xl),
          _SectionHeading(
            key: Key('destination-story-sides-heading-${model.storyKey}'),
            text: 'Different sides of ${model.titleEn}',
          ),
          const SizedBox(height: HelmSpacing.md),
          _AreasRow(
            storyKey: model.storyKey,
            areas: model.areas,
            onAreaTap: onAreaTap,
          ),
        ],
        if (model.hasInterests) ...[
          const SizedBox(height: HelmSpacing.xl),
          _SectionHeading(
            key: Key('destination-story-escape-heading-${model.storyKey}'),
            text: 'Make it your kind of escape',
          ),
          const SizedBox(height: HelmSpacing.md),
          _InterestsRow(
            storyKey: model.storyKey,
            interests: model.interests,
            onInterestTap: onInterestTap,
          ),
        ],
        if (model.showExplorePlaces && onExplorePlaces != null) ...[
          const SizedBox(height: HelmSpacing.xl),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton(
              key: Key('destination-story-explore-places-${model.storyKey}'),
              onPressed: onExplorePlaces,
              child: const Text('Explore all places'),
            ),
          ),
        ],
        if (model.showBuildCta && onBuildTrip != null) ...[
          const SizedBox(height: HelmSpacing.lg),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              key: Key('destination-story-build-${model.storyKey}'),
              onPressed: onBuildTrip,
              child: const Text('Build my journey'),
            ),
          ),
        ],
        ],
      ),
    );
  }
}

class _CinematicHero extends StatelessWidget {
  const _CinematicHero({
    required this.imageUrl,
    required this.semanticLabel,
  });

  final String imageUrl;
  final String semanticLabel;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      key: const Key('destination-story-hero'),
      borderRadius: BorderRadius.circular(HelmRadius.lg),
      child: HelmPreviewMediaFrame(
        imageUrl: imageUrl,
        semanticLabel: semanticLabel,
        borderRadius: BorderRadius.zero,
      ),
    );
  }
}

class _CompactEditorialHeader extends StatelessWidget {
  const _CompactEditorialHeader({required this.model});

  final DestinationStoryModel model;

  @override
  Widget build(BuildContext context) {
    return Padding(
      key: Key('destination-story-compact-header-${model.storyKey}'),
      padding: const EdgeInsets.only(top: HelmSpacing.xs),
      child: _TitleBlock(model: model),
    );
  }
}

class _TitleBlock extends StatelessWidget {
  const _TitleBlock({required this.model});

  final DestinationStoryModel model;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final nameAr = model.titleAr?.trim();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        HelmWrappingText(
          model.titleEn,
          textKey: const Key('destination-overview-name'),
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontSize: HelmTypeSize.page,
            fontWeight: FontWeight.w600,
            height: 1.2,
          ),
        ),
        if (nameAr != null && nameAr.isNotEmpty) ...[
          const SizedBox(height: HelmSpacing.xs),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: HelmDirectionalText(
              nameAr,
              key: const Key('destination-overview-name-ar'),
              textWidthBasis: TextWidthBasis.longestLine,
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.arabic,
                fontSize: HelmTypeSize.body,
                height: 1.5,
              ),
            ),
          ),
        ],
      ],
    );
  }
}

class _SectionHeading extends StatelessWidget {
  const _SectionHeading({super.key, required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Text(
      text,
      style: TextStyle(
        color: scheme.onSurface,
        fontFamily: HelmFonts.fraunces,
        fontSize: HelmTypeSize.section,
        fontWeight: FontWeight.w600,
        height: 1.25,
      ),
    );
  }
}

class _AreasRow extends StatelessWidget {
  const _AreasRow({
    required this.storyKey,
    required this.areas,
    this.onAreaTap,
  });

  final String storyKey;
  final List<DestinationStoryArea> areas;
  final ValueChanged<DestinationStoryArea>? onAreaTap;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      key: Key('destination-story-sides-row-$storyKey'),
      height: 168,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: areas.length,
        separatorBuilder: (_, __) => const SizedBox(width: HelmSpacing.md),
        itemBuilder: (context, index) {
          final area = areas[index];
          return _AreaCard(
            area: area,
            onTap: onAreaTap == null ? null : () => onAreaTap!(area),
          );
        },
      ),
    );
  }
}

class _AreaCard extends StatelessWidget {
  const _AreaCard({required this.area, this.onTap});

  final DestinationStoryArea area;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final showImage = helmResolvableMediaUrl(area.imageUrl);
    final nameAr = area.nameAr?.trim();

    return Semantics(
      button: onTap != null,
      label: area.nameEn,
      child: Material(
        key: Key('discover-item-${area.slug}'),
        color: scheme.surface,
        borderRadius: BorderRadius.circular(HelmRadius.md),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox(
            width: 148,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(
                  child: showImage
                      ? Image.network(
                          area.imageUrl!.trim(),
                          key: Key('destination-story-area-cover-${area.slug}'),
                          fit: BoxFit.cover,
                          semanticLabel: area.imageAlt ?? area.nameEn,
                          errorBuilder: (_, __, ___) => _AreaImageFallback(
                            label: area.nameEn,
                          ),
                        )
                      : _AreaImageFallback(label: area.nameEn),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    HelmSpacing.sm,
                    HelmSpacing.sm,
                    HelmSpacing.sm,
                    HelmSpacing.md,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        area.nameEn,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: scheme.onSurface,
                          fontFamily: HelmFonts.fraunces,
                          fontSize: HelmTypeSize.card,
                          fontWeight: FontWeight.w600,
                          height: 1.2,
                        ),
                      ),
                      if (nameAr != null && nameAr.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        HelmDirectionalText(
                          nameAr,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: scheme.onSurfaceVariant,
                            fontFamily: HelmFonts.arabic,
                            fontSize: HelmTypeSize.meta,
                            height: 1.4,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _AreaImageFallback extends StatelessWidget {
  const _AreaImageFallback({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return ColoredBox(
      color: scheme.surfaceContainerHighest,
      child: Center(
        child: Icon(
          Icons.landscape_outlined,
          color: scheme.onSurfaceVariant,
          semanticLabel: label,
        ),
      ),
    );
  }
}

class _InterestsRow extends StatelessWidget {
  const _InterestsRow({
    required this.storyKey,
    required this.interests,
    this.onInterestTap,
  });

  final String storyKey;
  final List<DestinationStoryInterest> interests;
  final ValueChanged<DestinationStoryInterest>? onInterestTap;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      key: Key('destination-story-escape-row-$storyKey'),
      height: 148,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: interests.length,
        separatorBuilder: (_, __) => const SizedBox(width: HelmSpacing.md),
        itemBuilder: (context, index) {
          final interest = interests[index];
          return _InterestCard(
            interest: interest,
            onTap: onInterestTap == null
                ? null
                : () => onInterestTap!(interest),
          );
        },
      ),
    );
  }
}

class _InterestCard extends StatelessWidget {
  const _InterestCard({required this.interest, this.onTap});

  final DestinationStoryInterest interest;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final url = interest.imageUrl!.trim();

    return Semantics(
      button: onTap != null,
      label: interest.labelEn,
      child: Material(
        key: Key('destination-story-interest-${interest.lookingFor.name}'),
        color: scheme.surface,
        borderRadius: BorderRadius.circular(HelmRadius.md),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox(
            width: 168,
            child: Stack(
              fit: StackFit.expand,
              children: [
                Image.network(
                  url,
                  fit: BoxFit.cover,
                  semanticLabel: interest.imageAlt ?? interest.labelEn,
                  errorBuilder: (_, __, ___) => ColoredBox(
                    color: scheme.surfaceContainerHighest,
                  ),
                ),
                DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [
                        Colors.transparent,
                        scheme.scrim.withValues(alpha: 0.55),
                      ],
                    ),
                  ),
                ),
                Positioned(
                  left: HelmSpacing.sm,
                  right: HelmSpacing.sm,
                  bottom: HelmSpacing.sm,
                  child: Text(
                    interest.labelEn,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Color(0xFFF3EFE6),
                      fontFamily: HelmFonts.fraunces,
                      fontSize: HelmTypeSize.card,
                      fontWeight: FontWeight.w600,
                      height: 1.2,
                      shadows: [
                        Shadow(
                          blurRadius: 8,
                          color: Color(0x66000000),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
