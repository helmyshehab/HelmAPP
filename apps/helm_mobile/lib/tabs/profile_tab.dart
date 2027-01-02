import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:url_launcher/url_launcher.dart';

import '../auth/traveler_session.dart';
import '../config/traveler_error_copy.dart';
import '../theme/helm_appearance_menu.dart';
import '../theme/helm_theme_controller.dart';
import '../theme/helm_tokens.dart';

enum _ProfileAuthMode { signIn, createAccount }

/// Hook for platform autofill save/no-save signaling (injectable in tests).
typedef ProfileAutofillFinisher = void Function({required bool shouldSave});

/// Traveler Profile — account session, appearance, and Trips shortcut.
class ProfileTab extends StatefulWidget {
  const ProfileTab({
    super.key,
    required this.auth,
    this.themeController,
    this.apiClient,
    this.privacyPolicyUrl =
        const String.fromEnvironment('HELM_PRIVACY_POLICY_URL'),
    this.hasPendingBuildHandoff = false,
    this.onOpenTrips,
    this.onOpenSupportInbox,
    this.onCancelBuildHandoff,
    this.finishAutofillContext,
  });

  final TravelerAuth auth;
  final HelmApiClient? apiClient;
  final String privacyPolicyUrl;
  final HelmThemeController? themeController;

  /// True when Explore/Packages sent the traveler here to unlock Build.
  final bool hasPendingBuildHandoff;

  final VoidCallback? onOpenTrips;
  final VoidCallback? onOpenSupportInbox;
  final VoidCallback? onCancelBuildHandoff;

  /// Defaults to [TextInput.finishAutofillContext].
  final ProfileAutofillFinisher? finishAutofillContext;

  @override
  State<ProfileTab> createState() => _ProfileTabState();
}

class _ProfileTabState extends State<ProfileTab> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  _ProfileAuthMode _mode = _ProfileAuthMode.signIn;
  bool _pending = false;
  String? _error;
  String? _info;

  /// True while [_submit] owns credential finalization (skip listener clears).
  bool _credentialSubmitInFlight = false;

  void _finishAutofill({required bool shouldSave}) {
    final finisher =
        widget.finishAutofillContext ?? TextInput.finishAutofillContext;
    finisher(shouldSave: shouldSave);
  }

  @override
  void initState() {
    super.initState();
    widget.auth.sessionListenable.addListener(_onSessionChanged);
  }

  @override
  void dispose() {
    widget.auth.sessionListenable.removeListener(_onSessionChanged);
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  void _onSessionChanged() {
    if (!mounted) return;
    // Credential submit finalizes autofill + password clear in [_submit].
    // Restored sessions never show the guest form — do not request a save.
    if (_credentialSubmitInFlight) {
      setState(() {
        _pending = false;
        _error = null;
        if (widget.auth.session != null) {
          _info = null;
        }
      });
      return;
    }
    setState(() {
      _pending = false;
      _error = null;
      if (widget.auth.session != null) {
        _info = null;
        _password.clear();
      }
    });
  }

  Future<void> _submit() async {
    if (_pending) return;
    final email = _email.text.trim().toLowerCase();
    final password = _password.text;
    if (!email.contains('@')) {
      setState(() => _error = 'Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setState(() => _error = 'Password must be at least 8 characters.');
      return;
    }

    setState(() {
      _pending = true;
      _error = null;
      _info = null;
      _credentialSubmitInFlight = true;
    });

    try {
      if (_mode == _ProfileAuthMode.signIn) {
        await widget.auth.signInWithPassword(email: email, password: password);
        if (!mounted) return;
        // Finalize save while fields still hold the submitted credentials,
        // before handoff navigation disposes this tab.
        _finishAutofill(shouldSave: true);
        _password.clear();
      } else {
        await widget.auth.signUpWithPassword(email: email, password: password);
        if (!mounted) return;
        if (widget.auth.session == null) {
          // Account created; confirmation required — still offer to save.
          _finishAutofill(shouldSave: true);
          _password.clear();
          setState(() {
            _pending = false;
            _info = kIsWeb && widget.hasPendingBuildHandoff
                ? 'Account created. Confirm your email, then return to this '
                    'Helm tab to continue your journey.'
                : 'Account created. Confirm your email, then sign in to continue.';
            _mode = _ProfileAuthMode.signIn;
          });
        } else {
          _finishAutofill(shouldSave: true);
          _password.clear();
        }
      }
    } catch (e) {
      if (!mounted) return;
      _finishAutofill(shouldSave: false);
      setState(() {
        _error = _mode == _ProfileAuthMode.createAccount
            ? travelerSignUpFailureDetail
            : travelerSignInFailureDetail;
        _pending = false;
      });
    } finally {
      _credentialSubmitInFlight = false;
    }
  }

  void _switchMode() {
    if (_pending) return;
    _finishAutofill(shouldSave: false);
    setState(() {
      _mode = _mode == _ProfileAuthMode.createAccount
          ? _ProfileAuthMode.signIn
          : _ProfileAuthMode.createAccount;
      _error = null;
      _info = null;
    });
  }

  Future<void> _signOut() async {
    if (_pending) return;
    setState(() {
      _pending = true;
      _error = null;
      _info = null;
    });
    try {
      await widget.auth.signOut();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = travelerSignOutFailureDetail;
        _pending = false;
      });
      return;
    }
    if (!mounted) return;
    setState(() => _pending = false);
  }

  Future<void> _openPrivacy() async {
    final uri = Uri.tryParse(widget.privacyPolicyUrl);
    if (uri != null &&
        uri.scheme == 'https' &&
        uri.host.isNotEmpty &&
        uri.userInfo.isEmpty) {
      try {
        if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
      } catch (_) {
        // A platform without a URL handler can still show the in-app notice.
      }
    }
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Privacy information'),
        content: const SingleChildScrollView(
          child: Text(
            'HELM uses your account details to sign you in and manage your '
            'saved trips. Your account settings include a request to delete '
            'your account. HELM reviews booking or payment records before '
            'removal. Trip Mode may save vouchers or photos on this device.',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  Future<void> _requestDeletion(TravelerSession session) async {
    final client = widget.apiClient;
    if (client == null || _pending) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Request account deletion?'),
        content: const Text(
          'HELM will review your request before deleting your account and '
          'saved trips. Any booking or payment records will be reviewed '
          'before removal.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('profile-confirm-deletion'),
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Request deletion'),
          ),
        ],
      ),
    );
    if (!mounted ||
        confirmed != true ||
        _pending ||
        widget.auth.session?.userId != session.userId) {
      return;
    }
    setState(() {
      _pending = true;
      _error = null;
      _info = null;
    });
    try {
      await client.requestAccountDeletion(
        accessToken: widget.auth.session!.accessToken,
      );
      if (!mounted || widget.auth.session?.userId != session.userId) return;
      setState(
          () => _info = 'Account deletion requested. HELM will review it.');
    } catch (_) {
      if (!mounted || widget.auth.session?.userId != session.userId) return;
      setState(() => _error = 'We couldn’t submit your request. Try again.');
    } finally {
      if (mounted && widget.auth.session?.userId == session.userId) {
        setState(() => _pending = false);
      }
    }
  }

  Widget _privacyLink() => TextButton(
        key: const Key('profile-privacy'),
        onPressed: _openPrivacy,
        child: const Text('Privacy policy'),
      );

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.auth.sessionListenable,
      builder: (context, _) {
        final current = widget.auth.session;
        return current == null
            ? _guestBody(context)
            : _signedInBody(context, current);
      },
    );
  }

  Widget _guestBody(BuildContext context) {
    final theme = Theme.of(context);
    final isCreate = _mode == _ProfileAuthMode.createAccount;
    final emailHints = const [AutofillHints.email, AutofillHints.username];
    final passwordHints = isCreate
        ? const [AutofillHints.newPassword]
        : const [AutofillHints.password];
    return ListView(
      key: const Key('profile-guest'),
      padding: const EdgeInsets.all(HelmSpacing.screen),
      children: [
        Text(
          'Profile',
          style: theme.textTheme.headlineMedium,
        ),
        const SizedBox(height: HelmSpacing.sm),
        Text(
          isCreate
              ? 'Create a traveler account to save private trip drafts.'
              : 'Sign in to save private trip drafts and manage your trips.',
          style: theme.textTheme.bodyMedium,
        ),
        if (widget.hasPendingBuildHandoff) ...[
          const SizedBox(height: HelmSpacing.md),
          Text(
            'Sign in to continue the trip you started.',
            key: const Key('profile-pending-handoff'),
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.primary,
            ),
          ),
        ],
        const SizedBox(height: HelmSpacing.xl),
        AutofillGroup(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                key: const Key('profile-sign-in-email'),
                controller: _email,
                enabled: !_pending,
                keyboardType: TextInputType.emailAddress,
                autofillHints: emailHints,
                autocorrect: false,
                enableSuggestions: false,
                decoration: const InputDecoration(
                  labelText: 'Email',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: HelmSpacing.md),
              TextField(
                key: const Key('profile-sign-in-password'),
                controller: _password,
                enabled: !_pending,
                obscureText: true,
                autofillHints: passwordHints,
                decoration: const InputDecoration(
                  labelText: 'Password',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
        ),
        if (_error != null) ...[
          const SizedBox(height: HelmSpacing.md),
          Text(
            _error!,
            key: const Key('profile-auth-error'),
            style: TextStyle(color: theme.colorScheme.error),
          ),
        ],
        if (_info != null) ...[
          const SizedBox(height: HelmSpacing.md),
          Text(
            _info!,
            key: const Key('profile-auth-info'),
            style: theme.textTheme.bodyMedium,
          ),
        ],
        const SizedBox(height: HelmSpacing.lg),
        FilledButton(
          key: isCreate
              ? const Key('profile-create-account-submit')
              : const Key('profile-sign-in-submit'),
          onPressed: _pending ? null : _submit,
          child: Text(
            _pending
                ? (isCreate ? 'Creating…' : 'Signing in…')
                : (isCreate ? 'Create account' : 'Sign in'),
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        TextButton(
          key: isCreate
              ? const Key('profile-switch-to-sign-in')
              : const Key('profile-switch-to-create-account'),
          onPressed: _pending ? null : _switchMode,
          child: Text(
            isCreate
                ? 'Already have an account? Sign in'
                : 'Need an account? Create account',
          ),
        ),
        if (widget.hasPendingBuildHandoff &&
            widget.onCancelBuildHandoff != null) ...[
          const SizedBox(height: HelmSpacing.sm),
          OutlinedButton(
            key: const Key('profile-cancel-handoff'),
            onPressed: _pending
                ? null
                : () {
                    _finishAutofill(shouldSave: false);
                    widget.onCancelBuildHandoff!();
                  },
            child: const Text('Continue browsing'),
          ),
        ],
        if (widget.themeController != null) ...[
          const SizedBox(height: HelmSpacing.xxl),
          _appearanceRow(context, widget.themeController!),
        ],
        _privacyLink(),
      ],
    );
  }

  Widget _signedInBody(BuildContext context, TravelerSession session) {
    final theme = Theme.of(context);
    final name = session.displayName?.trim();
    final email = session.email?.trim();
    return ListView(
      key: const Key('profile-signed-in'),
      padding: const EdgeInsets.all(HelmSpacing.screen),
      children: [
        Text(
          'Profile',
          style: theme.textTheme.headlineMedium,
        ),
        const SizedBox(height: HelmSpacing.xl),
        if (name != null && name.isNotEmpty) ...[
          Text(
            name,
            key: const Key('profile-display-name'),
            style: theme.textTheme.titleLarge,
          ),
          const SizedBox(height: HelmSpacing.xs),
        ],
        Text(
          email == null || email.isEmpty ? 'Signed in' : email,
          key: const Key('profile-email'),
          style: theme.textTheme.bodyLarge,
        ),
        const SizedBox(height: HelmSpacing.xl),
        if (widget.onOpenTrips != null)
          ListTile(
            key: const Key('profile-my-trips'),
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.map_outlined),
            title: const Text('My trips'),
            trailing: const Icon(Icons.chevron_right),
            onTap: widget.onOpenTrips,
          ),
        if (widget.onOpenSupportInbox != null)
          ListTile(
            key: const Key('profile-support-inbox'),
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.forum_outlined),
            title: const Text('Support Inbox'),
            trailing: const Icon(Icons.chevron_right),
            onTap: widget.onOpenSupportInbox,
          ),
        if (widget.themeController != null) ...[
          const SizedBox(height: HelmSpacing.md),
          _appearanceRow(context, widget.themeController!),
        ],
        if (_error != null) ...[
          const SizedBox(height: HelmSpacing.md),
          Text(
            _error!,
            key: const Key('profile-auth-error'),
            style: TextStyle(color: theme.colorScheme.error),
          ),
        ],
        if (_info != null) ...[
          const SizedBox(height: HelmSpacing.md),
          Text(_info!, key: const Key('profile-deletion-info')),
        ],
        const SizedBox(height: HelmSpacing.xl),
        _privacyLink(),
        if (widget.apiClient != null)
          TextButton(
            key: const Key('profile-delete-account'),
            onPressed: _pending ? null : () => _requestDeletion(session),
            child: const Text('Delete account'),
          ),
        OutlinedButton(
          key: const Key('profile-sign-out'),
          onPressed: _pending ? null : _signOut,
          child: Text(_pending ? 'Signing out…' : 'Sign out'),
        ),
      ],
    );
  }

  Widget _appearanceRow(BuildContext context, HelmThemeController controller) {
    final theme = Theme.of(context);
    return Row(
      key: const Key('profile-appearance'),
      children: [
        Expanded(
          child: Text(
            'Appearance',
            style: theme.textTheme.titleMedium,
          ),
        ),
        HelmAppearanceMenu(controller: controller),
      ],
    );
  }
}
