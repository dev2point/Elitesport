## Security Research Result

### Scope

- Target: dépôt `/home/niceboy/Elitesport`, branche `fix/security-hardening` basée sur `main` à `955921e`, arbre de travail modifié, aucun commit.
- Surface revue : page publique de réservation, Server Actions, Route Handlers, webhook FeexPay, admin/Better Auth, PDF/QR, schéma Drizzle, migrations SQL, configuration Next/Vercel et dépendances npm.
- Rapport initial : `SECURITY_REVIEW.md` créé sur `main` avec verdict PASS et risques résiduels R2/R3/R4/R6/R8/R9/R10.
- Commandes et références utilisées :
  - `npm audit --json > /tmp/opencode/npm-audit.json`
  - `npm audit --omit=dev --json > /tmp/opencode/npm-audit-prod-final-override.json`
  - `npm ls next postcss firebase-tools --depth=2`
  - `npx tsc --noEmit --pretty false`
  - `bun test`
  - `npm run lint`
  - `npm run build`
  - `npm run db:check`
  - `GIT_MASTER=1 git diff --check`
  - Documentation : Context7 Next.js, Vercel request headers (`https://vercel.com/docs/headers/request-headers`), source Next `base-server.js`.
- Aucune écriture en base de production, aucun appel FeexPay réel, aucun test destructif.

### Summary

No high-confidence exploitable application vulnerability identified after remediation.

- Verdict: PASS.
- Le rapport initial n’avait retenu aucun finding HIGH CONFIDENCE ; les durcissements demandés ont néanmoins été appliqués aux risques résiduels pertinents.
- L’audit npm initial signalait 17 alertes (16 `moderate`, 1 `high`, 0 `critical`). Après overrides ciblés, `npm audit` et `npm audit --omit=dev` signalent 0 alertes.
- Aucune migration majeure de framework ou de Tailwind n’a été effectuée : Next reste sur `15.5.29`, Tailwind sur `4.1.11`.
- Le conflit de peer `@feexpay/react-sdk` / `lucide-react` est préexistant ; l’installation de vérification a utilisé `--legacy-peer-deps` sans modification du code applicatif.

### Remediations

| ID | Risque initial | Correctif appliqué | Status |
|----|----------------|--------------------|--------|
| R2 | Origine QR/PDF dérivée des headers `host` / `x-forwarded-host` | `src/lib/booking-pdf.ts` expose `resolveAppOrigin()` ; `resolveBookingQrUrl()` n’accepte plus que `APP_URL`. La route renvoie 503 en français si `APP_URL` est absente, invalide ou `MY_APP_URL`. | Fixed |
| R3 | Webhook FeexPay accepté sans secret configuré | `verifyFeexPayWebhookAuthorization()` renvoie `false` pour un secret vide ; la route renvoie 503 `NOT_CONFIGURED` avant tout traitement. | Fixed |
| R4 | `bookingIdHint` client trop permissif | `processVerifiedFeexPayTransaction()` n’utilise le hint que si la transaction vérifiée contient un identifiant ou une référence exploitable, sinon `REFERENCE_MISMATCH`. | Fixed |
| R6 | Cookies `sameSite: 'none'` et origines localhost en production | `src/lib/auth.ts` valide les URL http(s), refuse loopback et exige `BETTER_AUTH_SECRET` en production ; cookies HTTPS en `sameSite: 'lax'`, `secure`, `httpOnly`. | Fixed |
| R7 | Dépendances vulnérables | Overrides npm ciblés sur `postcss`, `postcss-selector-parser`, `glob`, `minimatch`, `rimraf`, `uuid`, `@google-cloud/pubsub`, `@opentelemetry/core` et l’`esbuild` imbriqué sous `@esbuild-kit/core-utils`. | Fixed |
| R8 | RLS Better Auth non matérialisé dans `sql/` | `sql/004_better_auth_rls.sql` active RLS sur `user`, `session`, `account`, `verification`, sans policy ni grant. Migration idempotente à appliquer dans Supabase. | Fixed in code |
| R9 | Règle documentaire 1 h vs implémentation 60/90 min | `AGENTS.md` aligné sur 60 ou 90 minutes, départs aux heures et demi-heures, et 37 500 FCFA pour 90 minutes. | Fixed |
| R10 | Lien public `/reservation/[id]` expose nom/téléphone | Comportement conservé : le lien est un bearer token volontairement partagé via WhatsApp et `phone: booking.phone` préremplit FeexPay. | Accepted |

### Dependency Decisions

- `postcss` est épinglé à `8.5.34` en dépendance directe et via override ; l’ancien `postcss@8.4.31` imbriqué sous Next n’est plus présent.
- `@tailwindcss/typography` reste sur `0.5.20` avec `postcss-selector-parser@6.1.5` ; aucun downgrade majeur.
- `firebase-tools` reste sur `15.36.0` ; ses chaînes transitives sont corrigées par overrides ciblés, sans rétrogradation vers `13.11.2`.
- `@esbuild-kit/core-utils` utilise désormais `esbuild@0.28.2` ; `drizzle-kit` garde son `esbuild@0.25.12` compatible.
- L’installation avec `--legacy-peer-deps` est nécessaire uniquement à cause du conflit préexistant entre `@feexpay/react-sdk@1.5.8` (`lucide-react@^0.417.0`) et la racine (`lucide-react@^0.553.0`).
- npm 12 a affiché des avertissements `install-scripts` pour des scripts non approuvés par la configuration locale ; ils n’ont pas empêché tests, lint, build ni `drizzle-kit check`.

### Residual Risk

- Vérifier en production que `APP_URL`, `BETTER_AUTH_URL` et `BETTER_AUTH_SECRET` sont définis avec des valeurs non-loopback valides ; `APP_URL` pilote désormais les QR codes et les URLs self-referentielles.
- Vérifier que `FEEXPAY_WEBHOOK_SECRET` et `ADMIN_SETUP_TOKEN` sont définis avec des valeurs longues et uniques ; le webhook échoue volontairement en 503 si le secret manque.
- Appliquer `sql/004_better_auth_rls.sql` dans Supabase si les tables Better Auth existent déjà ; aucune écriture en base n’a été effectuée pendant cette revue.
- R10 reste une consideration de confidentialité acceptée : tout détenteur du lien UUID peut voir le nom et le téléphone de l’équipe.
- `npx tsc --noEmit --pretty false` échoue sur `TS2307: Cannot find module 'bun:test'` dans les fichiers `tests/*.test.ts`, alors que `npm run build` passe. Ce n’est pas une faille de sécurité, mais un écart de typecheck préexistant.

### Verification

- `npm audit --json` : `0 info`, `0 low`, `0 moderate`, `0 high`, `0 critical`, sortie `0`.
- `npm audit --omit=dev --json` : `0 info`, `0 low`, `0 moderate`, `0 high`, `0 critical`, sortie `0`.
- `bun test` : 62 pass, 0 fail, 476 expect() calls, 8 files.
- `npm run lint` : OK.
- `npm run build` : OK avec Next.js `15.5.29`, compilation en 33.8 s, 12/12 pages statiques générées, route table complète.
- `npm run db:check` : `Everything's fine`.
- `GIT_MASTER=1 git diff --check` : OK.
- LSP : 0 diagnostic dans `src/lib`, `app/api` et `tests`.
- Parcours 360 px vérifié avec un navigateur headless contre une base PostgreSQL temporaire (jamais Supabase) : `scrollWidth=360`, sélection du créneau du 29 Nov 2026 06h–07h, formulaire soumis, confirmation « Créneau bloqué 15 min » affichée, et ligne `pending` créée dans `elite_qa` (25 000 FCFA, téléphone normalisé `+2290197000000`, `expires_at` renseigné).
- Aucun commit effectué ; `Stop committing until I say go` reste respecté.
