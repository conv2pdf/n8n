# Consignes pour Claude

## Git, CI et livraison

Regle de Jamal (25/10/2026), prioritaire sur le flux par defaut de l'app (worktree, branche
`claude/*`, PR). Copie de ses consignes globales, que les sessions cloud ne chargent pas :
elle doit figurer dans le CLAUDE.md de chaque depot.

- **Trunk-based** : commit sur `main` (depuis un worktree : `git fetch`, rebase si
  `origin/main` a avance, `git push origin HEAD:main`). Pas de PR sauf demande explicite.
  Branche de session supprimee apres fusion.
- **Un go = livre** : un go sur un changement vaut commit + fusion sur `main` + push, en une
  fois. Ne jamais redemander pour le push ni pour la fusion. Sans go : commiter, puis
  demander le go en une question. Une publication reste a part : go explicite (pousser un
  tag de version, c'est publier sur npm).
- Une PR qui existe quand meme (session cloud, Dependabot) se fusionne dans le tour du go,
  apres test local (aucune CI ne tourne sur les PR), jamais laissee en attente d'une relance.
- **Valider en local**, pas sur GitHub Actions : `npm test` (build, puis tests contre une
  doublure de l'API, sans cle ni reseau) et `npm run lint`, qui applique les regles que n8n
  verifie. Pas de CI sur les pushes ni sur les PR : `ci.yml` ne se lance qu'a la main
  (`workflow_dispatch`), et `publish.yml` refait lint et tests avant de publier. Le depot
  est public et ses minutes gratuites, mais une execution se justifie par son utilite,
  jamais par sa gratuite. Regrouper les commits avant de pousser. Plus de `[skip ci]` dans
  les messages : aucun workflow ne part d'un push de `main`, et sur le commit d'une version
  il empecherait `publish.yml` de partir au tag.
- **Chaque version publiee a son tag et sa release GitHub** (regle du 22/11/2026). Tag annote
  `X.Y.Z`, sans `v`, pousse par sa ref (`git push origin refs/tags/X.Y.Z`, jamais `--tags`) ;
  le texte de la release reprend l'entree du CHANGELOG mot pour mot : le job `release` de
  `publish.yml` la cree une fois le paquet sur npm. Procedure complete : section suivante.
  Ne pas utiliser `npm run release` en local : release-it y reecrit le CHANGELOG par
  auto-changelog, puis cree et pousse lui-meme commit, tag et release.
- **Depot suivi en « Watch → All Activity »** (regle du 10/12/2026).

## Ce depot

- Noeud communautaire n8n officiel de l'API Conv2pdf, verifie par n8n : paquet npm
  `n8n-nodes-conv2pdf`. Ressources Document, E-Book, Image, PDF, Web Page et Account.
- **Publier une version**, sur go explicite :
  1. Commit `chore: release X.Y.Z` : entree `## X.Y.Z (AAAA-MM-JJ)` en tete du CHANGELOG,
     puis `npm version X.Y.Z --no-git-tag-version`.
  2. Pousser `main`, puis le tag annote : `git tag -a X.Y.Z -m "X.Y.Z: <le changement, en
     anglais>"`, `git push origin refs/tags/X.Y.Z`.
  3. `publish.yml` lint, teste, publie sur npm avec provenance par Trusted Publishing (OIDC,
     aucun jeton npm stocke), puis cree la release depuis la section du CHANGELOG.
  4. Controles : le registre npm ne sert la version qu'environ 2 min apres le job, et son
     CDN garde un 404 pendant 5 min : ne pas demander l'archive avant. Scanner officiel
     `@n8n/scan-community-package` sur `n8n-nodes-conv2pdf@X.Y.Z` (provenance, source
     attestee, lint), lance depuis PowerShell : le `tar` de Git Bash prend `C:` pour un
     hote. n8n repere seul la version et la met en revue, rien a soumettre. La version
     validee se lit sans compte, champ `npmVersion` :
     `curl -g 'https://api.n8n.io/api/community-nodes?filters[packageName][$eq]=n8n-nodes-conv2pdf'`.
- Noeud verifie : n8n exige la provenance npm depuis le 01/05/2026, donc aucune publication
  depuis le poste (ni `npm publish`, ni `n8n-node release --publish`).
- `npm run lint` (`n8n-node lint`) refuse `overrides` et `resolutions` dans package.json
  (regle `no-overrides-field`). Une alerte sur une dependance transitive que
  `@n8n/node-cli` retient ne se corrige donc pas ici : elle se classe en `tolerable_risk`
  sur go de Jamal, et la tentative de correctif de Dependabot echoue
  (`security_update_not_possible`), ce qui est attendu. Le correctif arrive avec une version
  de `@n8n/node-cli` qui leve l'epinglage.
- Aucune dependance a l'execution : le paquet ne publie que `dist`, avec `n8n-workflow` en
  peer ; tout l'arbre npm est de l'outillage de developpement. `npm ci` prend 6 a 10 min
  sur le poste de Jamal.
- Jamais de cle live (`cpdf_live_`) dans un test ou un essai : une conversion reelle
  consomme une unite du quota. Un essai dans n8n se fait avec une cle factice et une API
  locale.
- Jumeau de mailprobe/n8n : memes outils, meme arbre de dependances, memes workflows (sauf
  le job `check-trusted-publisher`, propre a conv2pdf/n8n) ; les alertes et les remontees
  de dependances arrivent sur les deux a la fois.

@AGENTS.md
