# Brazen.Scott Privacy Policy (publication draft)

> **Status: DRAFT — NOT READY TO PUBLISH.** This draft is based on a source-code and connected-backend inspection of the `App` branch. The production environment, provider contracts, retention periods, deletion behavior, and legal operator details still need verification. Do not represent unresolved items as confirmed facts.

**Last updated:** 2026-12-05  
**App:** Brazen.Scott  
**Legal operator:** [INSERT LEGAL NAME]  
**Privacy contact:** [INSERT PRIVACY EMAIL]  
**Public policy URL:** [INSERT URL]

## 1. What this app does

Brazen.Scott is an adults-only private relationship app. It includes account and partner-linking features, messaging and notifications, journals and personal records, intimacy-related features, family-planning features, private media, and optional AI assistance.

The app is intended for adults aged 18 and older.

## 2. Information that may be collected or stored

### Account and profile information
We process information needed to create and manage accounts, such as email addresses, account identifiers, profile details, relationship-linking information, and app preferences.

Supabase provides the app's authentication and database services.

### Information you add to the app
Depending on which features you use, information may include:
- Messages, notes, journals, diary entries, check-ins, and relationship activity.
- Relationship details, preferences, boundaries, and safewords.
- Intimacy-related information and body profiles.
- Family-planning information, including cycle, contraception, pregnancy, and baby-name records.
- Tasks, rewards, reminders, and other relationship records.
- Photos, videos, captions, and other media you choose to upload.

Some records are individual to an account. Other records are shared with a linked partner or stored as part of a shared relationship space. The exact visibility depends on the feature and its permissions.

This information can be sensitive. Please only add information you are comfortable storing in the app and sharing with any linked partner who can access the relevant feature.

### Device and technical information
The app and its service providers may process technical information needed to operate the app, such as app version, operating system, device or installation identifiers, network and request metadata, crash or error details, and update-related identifiers.

The app includes diagnostic and bug-reporting functionality. Source code is designed to omit sensitive request headers, request bodies, query strings, and authentication tokens from diagnostic reports. This is a code-level safeguard, not a guarantee that every diagnostic path contains no personal information.

### Push notification registration
If you enable push notifications, the app requests device notification permission and obtains an Expo push token for the app installation. The app sends that token and the device platform to Supabase for registration. The backend uses the registration to route notifications to the relevant account/device.

Expo's push service may pass messages to downstream delivery services, including Firebase Cloud Messaging on Android and Apple Push Notification service on iOS. The exact provider path depends on the device platform and Expo configuration.

The app's visible notification wording is designed to be discreet. Notification delivery can still expose the generic notification text and timing on a device's lock screen, depending on the device's settings.

### AI assistant information
When you choose to use the built-in AI assistant, the app sends your request and supporting context to its configured AI provider, Anthropic, to generate a response.

The inspected backend assembles contextual information from the shared couple/account data. Depending on the feature and the data available, this can include information about both linked partners, profile information, relationship records, preferences, and saved AI memory/context. This means the provider may receive more than the words in the latest message.

The app also has AI memory features. Clearing AI memories is not the same as deleting account data, journals, messages, or other app records.

### External AI connections
The app includes a feature for connecting external AI services. When you authorize a connection, information may be made available to that service according to the permissions and scopes shown during authorization. The data available and whether the connection can write data depend on the specific integration and authorization.

Review the provider and requested permissions before approving a connection.

### Email notifications
The backend includes an email notification integration using Resend. If enabled for a feature, the email address and notification content needed to send the message may be processed by Resend. Confirm current production behavior and preferences before publication.

## 3. Why information is used

Information is used to:
- Create accounts and authenticate users.
- Link partners and provide relationship features.
- Store, retrieve, and display records and media users choose to add.
- Provide notifications and optional email updates.
- Respond to AI requests when users choose AI features.
- Support user-authorized external AI connections.
- Diagnose errors, protect the service, and maintain reliability.
- Check for and deliver app updates.

## 4. Who processes information

The inspected app configuration and backend include these service providers:

- **Supabase:** account authentication, database, backend functions, and private media storage.
- **Anthropic:** processing requests for the built-in AI assistant.
- **Expo:** app infrastructure, Expo push-token registration and over-the-air update infrastructure.
- **Google Firebase Cloud Messaging:** downstream push delivery for Android through the configured push infrastructure, where applicable.
- **Apple Push Notification service:** downstream push delivery for Apple devices, where applicable.
- **Resend:** email delivery integration.
- **External AI providers:** providers you choose to connect and authorize.

These providers process information to provide their services. Their own privacy terms and data-handling practices also apply. The current production provider list and contracts must be verified before this policy is published.

We do not intend to sell personal information. We may disclose information where required by law or where reasonably necessary to protect users, the app, or its security.

## 5. Sharing with a linked partner

Brazen.Scott is designed to support shared relationship features. Information you add to a shared feature may be visible to your linked partner. Some information may also be used as context for the built-in AI assistant.

Do not assume that information entered into a shared feature is private from your linked partner. Check the feature's visibility and permissions before adding sensitive information.

Leaving or closing a relationship may affect both partners' access. The exact behavior and retained records must be confirmed against the production deletion and relationship-closure implementation.

## 6. Data storage and international processing

The currently inspected App backend, **BrazenMalice BE**, is hosted in the United States (US East, `us-east-1`). A separate Supabase project also exists and was not changed during this review. The repository documentation indicates that development, staging, and production app configuration have previously shared the same backend credentials.

**Production project identity, hosting region, and environment separation must still be verified before launch.** Do not assume the current App backend is an isolated production environment.

Service providers may process information in countries other than the country where you live.

## 7. Your controls

Depending on the feature and device, you can:
- Change account and app preferences.
- Enable or disable push notifications in the app and device settings.
- Manage optional email notification preferences where available.
- Clear saved AI memories using the in-app memory control.
- Review and disconnect external AI connections where supported.
- Request access to, correction of, or deletion of personal information by contacting the privacy address below.

Turning off operating-system notification permission may stop visible notifications, but it does not necessarily remove a token already stored on the backend. The app's in-app disable and sign-out paths attempt to unregister the current device token. Token cleanup after permission revocation, token rotation, and account deletion must be tested.

## 8. Retention and deletion

Information is retained for as long as needed to provide the app, maintain security, and meet applicable legal requirements.

The inspected app includes an account-deletion flow that deletes the user's authentication account and performs related cleanup. The code and database behavior must be tested to establish exactly which individual records, shared relationship records, uploaded media, notification tokens, provider-side copies, logs, and backups are deleted or retained.

Do not assume that clearing AI memory deletes other app data. Do not assume that deleting an account immediately removes information from backups or provider systems.

Before publication, the operator must define retention periods for closed relationship records, logs, backups, notification registrations, and any retained shared data, and document the actual deletion behavior.

To request access, correction, or deletion, contact: [INSERT PRIVACY EMAIL].

## 9. Security

The app uses security measures including authenticated access, Supabase row-level security on inspected application tables, private storage buckets in the inspected project, and secure storage for native authentication sessions.

No online service can guarantee complete security. Security settings, database policies, storage access, provider credentials, and production deployment must be reviewed continuously.

## 10. Children's privacy

Brazen.Scott is intended for adults aged 18 and older and is not designed for children. Do not create an account if you are under 18.

## 11. Changes and contact

We may update this policy when the app, its providers, or its data practices change. Material changes will be communicated through an appropriate app or website notice.

**Legal operator:** [INSERT LEGAL NAME]  
**Privacy contact:** [INSERT PRIVACY EMAIL]  
**Public policy URL:** [INSERT URL]

---

## Operator publication checklist (remove from public copy)

- [ ] Confirm legal operator name, contact email, and public URL.
- [ ] Confirm production Supabase project, region, and separate production credentials.
- [ ] Confirm actual Firebase/Expo/APNs routing and provider contracts.
- [ ] Confirm Anthropic account terms, retention settings, and data-processing terms.
- [ ] Confirm external AI connection scopes, providers, and revoke behavior.
- [ ] Confirm Resend production usage and exact email content.
- [ ] Test account deletion, relationship closure, media deletion, token deletion, logs, and backups.
- [ ] Set and publish retention periods.
- [ ] Verify privacy rights/contact process and applicable legal requirements.
- [ ] Obtain legal review before publication.
