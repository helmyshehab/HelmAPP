import 'package:flutter/material.dart';

import '../../theme/helm_colors.dart';
import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_preview_chrome.dart';
import 'trip_preview_editorial.dart';
import 'trip_preview_presentation.dart';

/// Destination-independent feasible journey preview.
///
/// Adapters supply [TripPreviewPresentation]. This widget does not branch on
/// a destination name or planner type.
class TripPreviewScaffold extends StatefulWidget {
  const TripPreviewScaffold({super.key, required this.presentation});

  final TripPreviewPresentation presentation;

  @override
  State<TripPreviewScaffold> createState() => _TripPreviewScaffoldState();
}

class _TripPreviewScaffoldState extends State<TripPreviewScaffold> {
  final Map<TripPreviewSectionId, ScrollController> _scrolls = {};

  TripPreviewPresentation get _presentation => widget.presentation;

  ScrollController _scrollFor(TripPreviewSectionId id) {
    return _scrolls.putIfAbsent(id, ScrollController.new);
  }

  @override
  void dispose() {
    for (final scroll in _scrolls.values) {
      scroll.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final presentation = _presentation;
    final sections = presentation.capabilities.sections;
    final active = presentation.activeSection.clamp(0, sections.length - 1);
    final footer = presentation.capabilities.showEstimateFooter
        ? presentation.footer
        : null;
    final budget =
        presentation.capabilities.showBudget ? presentation.budget : null;

    return Scaffold(
      bottomNavigationBar: footer == null
          ? null
          : TripPreviewStickyFooter(
              showCheckout: footer.showCheckout,
              continuing: footer.continuing,
              onContinue: footer.onContinue,
              restriction: footer.restriction,
              restrictionKey: footer.restrictionKey,
              quoteError: footer.quoteError,
              continueLabel: footer.continueLabel,
              continuingLabel: footer.continuingLabel,
              estimateNote: footer.estimateNote,
            ),
      body: Column(
        children: [
          TripPreviewHeader(
            onBack: presentation.onBack,
            onBookmark: presentation.onBookmark,
            saving: presentation.saving,
            saved: presentation.saved,
            dirty: presentation.dirty,
          ),
          if (budget != null)
            TripPreviewBudgetSummary(
              totalEgpLabel: budget.totalEgpLabel,
              differenceLabel: budget.differenceLabel,
              overBudget: budget.overBudget,
              onOpenBreakdown: budget.onOpenBreakdown,
            ),
          TripPreviewSectionNav(
            activeIndex: active,
            sections: [
              for (final section in sections) tripPreviewSectionLabel(section),
            ],
            onSelected: presentation.onSelectSection,
          ),
          Expanded(
            child: IndexedStack(
              key: const Key('trip-preview'),
              index: active,
              sizing: StackFit.expand,
              children: [
                for (final section in sections) _panel(section, presentation),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _panel(
      TripPreviewSectionId section, TripPreviewPresentation presentation) {
    return SingleChildScrollView(
      controller: _scrollFor(section),
      child: switch (section) {
        TripPreviewSectionId.itinerary => _itinerary(presentation),
        TripPreviewSectionId.flights => _flights(presentation),
        TripPreviewSectionId.stays => _stays(presentation),
        TripPreviewSectionId.details => _details(presentation),
        TripPreviewSectionId.tripMode => TripPreviewTripModePanel(
            onPreview: presentation.onOpenTripMode,
          ),
      },
    );
  }

  Widget _itinerary(TripPreviewPresentation presentation) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final interests = presentation.interestsLabel;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TripPreviewHero(
          destinationName: presentation.destinationName,
          nightsLabel: presentation.nightsLabel,
          travelersLabel: presentation.travelersLabel,
          imageUrl: presentation.heroImageUrl,
          imageAlt: presentation.heroImageAlt,
        ),
        TripPreviewInterestPaceTags(
          paceText: presentation.paceText,
          interestsLabel: interests,
          onEditPace: presentation.onEditPace,
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            HelmSpacing.screen,
            HelmSpacing.md,
            HelmSpacing.screen,
            HelmSpacing.sm,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (presentation.routeAdjustmentNote != null ||
                  presentation.sparseCoverageNote != null) ...[
                if (presentation.routeAdjustmentNote case final adjustment?)
                  Text(
                    adjustment,
                    key: const Key('trip-preview-route-adjustment'),
                    style: theme.textTheme.bodyMedium,
                  ),
                if (presentation.sparseCoverageNote case final sparse?) ...[
                  if (presentation.routeAdjustmentNote != null)
                    const SizedBox(height: HelmSpacing.sm),
                  Text(
                    sparse,
                    key: const Key('trip-preview-sparse-coverage'),
                    style: theme.textTheme.bodyMedium,
                  ),
                ],
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton(
                    key: const Key('trip-preview-adjust-route'),
                    onPressed: presentation.onAdjustRoute,
                    child: const Text('Adjust areas'),
                  ),
                ),
                const SizedBox(height: HelmSpacing.lg),
              ],
              if (presentation.fitReasons.isNotEmpty) ...[
                ExpansionTile(
                  key: const Key('trip-preview-fit-title'),
                  initiallyExpanded: true,
                  tilePadding: EdgeInsets.zero,
                  childrenPadding: EdgeInsets.zero,
                  title: Text(
                    'Why this fits your trip',
                    style: TextStyle(
                      color: scheme.onSurfaceVariant,
                      fontFamily: HelmFonts.outfit,
                      fontFamilyFallback: HelmFonts.arabicFallback,
                      fontSize: HelmTypeSize.meta,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  children: [
                    Align(
                      alignment: AlignmentDirectional.centerStart,
                      child: Text(
                        presentation.fitReasons.join(' · '),
                        key: const Key('trip-preview-fit-reason-0'),
                        style: theme.textTheme.bodySmall,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: HelmSpacing.lg),
              ],
              TripPreviewSectionHeading(
                presentation.daysHeading,
                subtitle: presentation.daysSubtitle,
              ),
              const SizedBox(height: HelmSpacing.md),
              for (final day in presentation.days) _DayCard(day: day),
            ],
          ),
        ),
      ],
    );
  }

  Widget _summary(TripPreviewPresentation presentation) {
    return TripPreviewJourneySummary(
      destinationName: presentation.destinationName,
      nightsLabel: presentation.nightsLabel,
      travelersLabel: presentation.travelersLabel,
      paceText: presentation.paceText,
      interestsLabel: presentation.interestsLabel,
      onEditPace: presentation.onEditPace,
    );
  }

  Widget _flights(TripPreviewPresentation presentation) {
    final flights = presentation.flights;
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _summary(presentation),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            HelmSpacing.screen,
            HelmSpacing.sm,
            HelmSpacing.screen,
            HelmSpacing.sm,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const TripPreviewSectionHeading('Getting there'),
              const SizedBox(height: HelmSpacing.xs),
              Text(
                flights?.basisNote ?? '',
                style: theme.textTheme.bodySmall,
              ),
              const SizedBox(height: HelmSpacing.md),
              if (flights != null)
                for (final option in flights.choices)
                  Padding(
                    padding: const EdgeInsets.only(bottom: HelmSpacing.md),
                    child: TripPreviewFlightCard(
                      key: Key('trip-flight-${option.optionId}'),
                      selected: option.selected,
                      onTap: option.onTap,
                      title: option.title,
                      priceLabel: option.priceLabel,
                      basisLabel: option.basisLabel,
                      statusLabel: option.statusLabel,
                    ),
                  ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _stays(TripPreviewPresentation presentation) {
    final stays = presentation.stays;
    final theme = Theme.of(context);
    final grouped = stays.groups.isNotEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _summary(presentation),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            HelmSpacing.screen,
            HelmSpacing.sm,
            HelmSpacing.screen,
            HelmSpacing.sm,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const TripPreviewSectionHeading('Somewhere to unwind'),
              const SizedBox(height: HelmSpacing.sm),
              if (grouped) ...[
                if (stays.intro != null)
                  Text(stays.intro!, style: theme.textTheme.bodySmall),
                if (stays.intro != null) const SizedBox(height: HelmSpacing.sm),
                for (final group in stays.groups)
                  Padding(
                    padding: const EdgeInsets.only(bottom: HelmSpacing.md),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (group.title != null) ...[
                          Text(
                            group.title!,
                            style: theme.textTheme.titleMedium,
                          ),
                          const SizedBox(height: HelmSpacing.sm),
                        ],
                        LayoutBuilder(
                          builder: (context, constraints) {
                            return HelmPreviewMediaFrame(
                              key: group.imageKey,
                              imageUrl: group.imageUrl,
                              semanticLabel: group.semanticLabel,
                              placeholderIcon: group.placeholderIcon,
                              height: HelmPreviewMediaFrame
                                  .experienceHeightForWidth(
                                constraints.maxWidth,
                              ),
                            );
                          },
                        ),
                        if (group.summaryLine != null) ...[
                          const SizedBox(height: HelmSpacing.sm),
                          Text(
                            group.summaryLine!,
                            key: group.summaryKey,
                            style: theme.textTheme.bodyMedium,
                          ),
                        ],
                        ...group.choices,
                      ],
                    ),
                  ),
                if (stays.moveDayLine != null)
                  Text(
                    stays.moveDayLine!,
                    key: stays.moveDayKey,
                    style: theme.textTheme.bodySmall,
                  ),
              ] else ...[
                if (stays.intro != null) ...[
                  Text(stays.intro!, style: theme.textTheme.bodySmall),
                  const SizedBox(height: HelmSpacing.md),
                ],
                ...stays.choices,
                if (stays.addStay != null) ...[
                  const SizedBox(height: HelmSpacing.sm),
                  stays.addStay!,
                ],
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _details(TripPreviewPresentation presentation) {
    final details = presentation.details;
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _summary(presentation),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            HelmSpacing.screen,
            HelmSpacing.sm,
            HelmSpacing.screen,
            HelmSpacing.xl,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const TripPreviewSectionHeading('The finer details'),
              const SizedBox(height: HelmSpacing.md),
              if (details.priceBreakdown case final breakdown?) ...[
                breakdown,
                const SizedBox(height: HelmSpacing.md),
              ],
              if (details.surpriseText case final surprise?) ...[
                Text(
                  surprise,
                  key: const Key('trip-preview-surprise'),
                  style: theme.textTheme.bodyMedium,
                ),
                const SizedBox(height: HelmSpacing.md),
              ],
              Material(
                color: scheme.surface,
                shape: RoundedRectangleBorder(
                  borderRadius: const BorderRadius.all(
                    Radius.circular(HelmRadius.lg),
                  ),
                  side: BorderSide(color: scheme.outlineVariant),
                ),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(
                    HelmSpacing.lg,
                    HelmSpacing.md,
                    HelmSpacing.sm,
                    HelmSpacing.md,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              'Your travel preferences',
                              style: TextStyle(
                                color: scheme.onSurface,
                                fontFamily: HelmFonts.fraunces,
                                fontFamilyFallback: HelmFonts.arabicFallback,
                                fontSize: HelmTypeSize.card,
                                height: 1.2,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ),
                          if (details.showPreferenceEdit)
                            IconButton(
                              key: const Key('trip-preview-edit-reservations'),
                              tooltip: 'Edit reservations',
                              onPressed: details.onEditPreferences,
                              icon: const Icon(Icons.edit_outlined, size: 20),
                            ),
                        ],
                      ),
                      for (final preference in details.preferences)
                        TripPreviewPreferenceRow(
                          icon: preference.icon,
                          label: preference.label,
                          value: preference.value,
                          showDivider: preference.showDivider,
                        ),
                    ],
                  ),
                ),
              ),
              if (details.uncertainties.isNotEmpty) ...[
                const SizedBox(height: HelmSpacing.md),
                ExpansionTile(
                  key: const Key('trip-preview-uncertainty-title'),
                  initiallyExpanded: true,
                  tilePadding: EdgeInsets.zero,
                  childrenPadding: EdgeInsets.zero,
                  title: Text(
                    'Demo limitations & unconfirmed preferences',
                    style: theme.textTheme.titleSmall,
                  ),
                  children: [
                    for (final line in details.uncertainties)
                      Align(
                        alignment: AlignmentDirectional.centerStart,
                        child: Padding(
                          padding: const EdgeInsets.only(
                            bottom: HelmSpacing.xs,
                          ),
                          child: Text(
                            '• $line',
                            style: theme.textTheme.bodyMedium,
                          ),
                        ),
                      ),
                  ],
                ),
              ],
              if (details.catalogNote != null) ...[
                const SizedBox(height: HelmSpacing.md),
                Text(
                  details.catalogNote!,
                  style: theme.textTheme.bodySmall,
                ),
              ],
              if (details.coverage != null) ...[
                const SizedBox(height: HelmSpacing.lg),
                details.coverage!,
              ],
              if (details.requestStatusLabel case final status?) ...[
                const SizedBox(height: HelmSpacing.sm),
                Text(
                  status,
                  key: const Key('trip-preview-request-status'),
                ),
              ],
              if (details.showEditAnswers) ...[
                const SizedBox(height: HelmSpacing.lg),
                TripPreviewDetailAction(
                  key: const Key('trip-preview-edit'),
                  icon: Icons.edit_outlined,
                  label: 'Edit answers',
                  filled: false,
                  onPressed: details.onEditAnswers,
                ),
              ],
              if (details.showBackToExplore) ...[
                const SizedBox(height: HelmSpacing.sm),
                TripPreviewDetailAction(
                  key: const Key('trip-preview-back-to-explore'),
                  icon: Icons.explore_outlined,
                  label: 'Back to Explore',
                  filled: false,
                  quiet: true,
                  onPressed: details.onBackToExplore,
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _DayCard extends StatelessWidget {
  const _DayCard({required this.day});

  final TripPreviewDayView day;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      key: Key('trip-preview-day-${day.dayNumber}'),
      padding: const EdgeInsets.only(bottom: HelmSpacing.xl),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TripPreviewDayHeader(
            dayNumber: day.dayNumber,
            title: day.title,
            subtitle: day.subtitle,
            dateLabel: day.dateLabel,
            expanded: day.expanded,
            onToggle: day.onToggle,
          ),
          if (day.expanded) ...[
            if (day.note != null) ...[
              const SizedBox(height: HelmSpacing.sm),
              Text(
                day.note!,
                key: Key('trip-preview-day-note-${day.dayNumber}'),
                style: theme.textTheme.bodySmall,
              ),
            ],
            const SizedBox(height: HelmSpacing.md),
            if (day.stops.isEmpty && day.openLabel != null)
              Text(
                day.openLabel!,
                key: Key('trip-preview-day-${day.dayNumber}-open'),
                style: theme.textTheme.bodyMedium,
              ),
            for (final stop in day.stops)
              _StopBlock(key: Key('trip-stop-${stop.slug}'), stop: stop),
            if (day.editor != null)
              Padding(
                padding: const EdgeInsetsDirectional.only(start: 36),
                child: day.editor!,
              ),
            if (day.foodText != null) ...[
              const SizedBox(height: HelmSpacing.md),
              Padding(
                padding: const EdgeInsetsDirectional.only(start: 36),
                child: TripPreviewFoodSuggestion(
                  key: Key('trip-preview-day-${day.dayNumber}-food'),
                  text: day.foodText!,
                ),
              ),
            ],
          ],
        ],
      ),
    );
  }
}

class _StopBlock extends StatelessWidget {
  const _StopBlock({super.key, required this.stop});

  final TripPreviewStopView stop;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final timeIcon = tripPreviewTimeOfDayIcon(stop.roleLabel);
    final timelineColor = scheme.brightness == Brightness.dark
        ? scheme.primary.withValues(alpha: 0.45)
        : HelmColors.sage.withValues(alpha: 0.85);

    return Padding(
      padding: const EdgeInsets.only(bottom: HelmSpacing.md),
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SizedBox(
              width: 28,
              child: Column(
                children: [
                  Padding(
                    padding: EdgeInsets.only(top: stop.showTime ? 2 : 0),
                    child: Icon(timeIcon, size: 18, color: scheme.primary),
                  ),
                  if (!stop.isLast)
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 4),
                        child: Center(
                          child: ColoredBox(
                            color: timelineColor,
                            child: const SizedBox(
                              width: 2,
                              height: double.infinity,
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(width: HelmSpacing.sm),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (stop.showTime)
                    Padding(
                      padding: const EdgeInsets.only(bottom: HelmSpacing.xs),
                      child: Text(
                        stop.roleLabel.toUpperCase(),
                        style: TextStyle(
                          color: scheme.onSurfaceVariant,
                          fontFamily: HelmFonts.outfit,
                          fontFamilyFallback: HelmFonts.arabicFallback,
                          fontSize: HelmTypeSize.meta,
                          fontWeight: FontWeight.w600,
                          letterSpacing: 0.6,
                          height: 1.3,
                        ),
                      ),
                    ),
                  Material(
                    color: scheme.surface,
                    elevation: scheme.brightness == Brightness.dark ? 1 : 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: const BorderRadius.all(
                        Radius.circular(HelmRadius.md),
                      ),
                      side: BorderSide(color: scheme.outlineVariant),
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: Padding(
                      padding: const EdgeInsets.all(HelmSpacing.sm),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              SizedBox(
                                width: 72,
                                height: 72,
                                child: HelmPreviewMediaFrame(
                                  key: Key('trip-stop-cover-${stop.slug}'),
                                  imageUrl: stop.imageUrl,
                                  semanticLabel: stop.imageAlt ?? stop.name,
                                  placeholderIcon: Icons.hiking,
                                  borderRadius: const BorderRadius.all(
                                    Radius.circular(HelmRadius.sm),
                                  ),
                                  height: 72,
                                ),
                              ),
                              const SizedBox(width: HelmSpacing.sm),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      stop.categoryLabel,
                                      style: TextStyle(
                                        color: scheme.onSurfaceVariant,
                                        fontFamily: HelmFonts.outfit,
                                        fontFamilyFallback:
                                            HelmFonts.arabicFallback,
                                        fontSize: HelmTypeSize.meta,
                                        height: HelmArabicType.bodyLineHeight,
                                      ),
                                    ),
                                    Text(
                                      stop.name,
                                      style: TextStyle(
                                        color: scheme.onSurface,
                                        fontFamily: HelmFonts.fraunces,
                                        fontFamilyFallback:
                                            HelmFonts.arabicFallback,
                                        fontSize: HelmTypeSize.bodySmall,
                                        height: 1.25,
                                        fontWeight: FontWeight.w600,
                                        decoration: stop.removed
                                            ? TextDecoration.lineThrough
                                            : null,
                                      ),
                                    ),
                                    Text(
                                      stop.description,
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: theme.textTheme.bodySmall,
                                    ),
                                    if (stop.priceLabel != null)
                                      Padding(
                                        padding: const EdgeInsets.only(
                                          top: HelmSpacing.xs,
                                        ),
                                        child: Text(
                                          stop.priceLabel!,
                                          key: Key(
                                            'trip-activity-price-${stop.slug}',
                                          ),
                                          style: TextStyle(
                                            color: scheme.onSurface,
                                            fontFamily: HelmFonts.fraunces,
                                            fontFamilyFallback:
                                                HelmFonts.arabicFallback,
                                            fontSize: HelmTypeSize.meta,
                                            fontWeight: FontWeight.w500,
                                            height: 1.2,
                                          ),
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              if (stop.showMenu)
                                PopupMenuButton<int>(
                                  key: Key('trip-stop-menu-${stop.slug}'),
                                  tooltip: 'Experience actions',
                                  onSelected: (index) {
                                    if (index < 0 ||
                                        index >= stop.actions.length) {
                                      return;
                                    }
                                    stop.actions[index].onSelected?.call();
                                  },
                                  itemBuilder: (_) => [
                                    for (var i = 0;
                                        i < stop.actions.length;
                                        i++)
                                      PopupMenuItem(
                                        key: stop.actions[i].key,
                                        value: i,
                                        enabled: stop.actions[i].enabled,
                                        child: Text(stop.actions[i].label),
                                      ),
                                  ],
                                  child: const SizedBox(
                                    width: 48,
                                    height: 48,
                                    child: Icon(Icons.more_vert),
                                  ),
                                ),
                            ],
                          ),
                          if (stop.showDetails && stop.detailBody != null)
                            ExpansionTile(
                              key: Key('trip-activity-details-${stop.slug}'),
                              tilePadding: EdgeInsets.zero,
                              expandedAlignment: Alignment.centerLeft,
                              expandedCrossAxisAlignment:
                                  CrossAxisAlignment.start,
                              title: Text(
                                'Activity details',
                                style: theme.textTheme.labelLarge,
                              ),
                              children: [
                                if (stop.detailArea case final area?)
                                  Padding(
                                    padding: const EdgeInsets.only(
                                      bottom: HelmSpacing.xs,
                                    ),
                                    child: Text(
                                      area,
                                      style: theme.textTheme.titleSmall,
                                    ),
                                  ),
                                Text(stop.detailBody!),
                                const SizedBox(height: HelmSpacing.xs),
                                Text(
                                  'Confirm the duration, meeting point, and what to bring with the activity provider.',
                                  style: theme.textTheme.bodySmall,
                                ),
                              ],
                            ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
