# ActivityWatch

Vos ordinateurs dans Gladys, depuis [ActivityWatch](https://activitywatch.net),
le suivi du temps libre et open source qui tourne sur votre ordinateur :
quelqu'un est-il au clavier, l'application au premier plan, le temps
d'activité du jour et le temps passé dans l'une de vos catégories. Avec des
déclencheurs de scène quand vous quittez un ordinateur ou y revenez, une
action de scène et un widget de tableau de bord.

## Ce que vous obtenez

Un appareil par ordinateur connu du serveur ActivityWatch (nommé d'après son
nom d'hôte, `desk-pc`), avec ces fonctionnalités :

- **Au clavier** : 1 pendant que l'ordinateur est utilisé, 0 quand personne
  n'a touché le clavier ni la souris depuis un moment (3 minutes par défaut
  dans ActivityWatch), ou quand l'ordinateur est éteint ou en veille (pas de
  données récentes) ;
- **Application au premier plan** (`firefox`, `Code`…, `Aucune` quand
  l'ordinateur est éteint) ;
- **Temps d'activité aujourd'hui** (minutes au clavier, depuis minuit dans le
  fuseau horaire de Gladys) ;
- **Titre de la fenêtre** : seulement si vous activez **Publier le titre de
  la fenêtre** (désactivé par défaut : un titre peut montrer un document, une
  page web ou un message) ;
- **Temps Work aujourd'hui** (pour une catégorie nommée `Work`) : seulement
  si vous choisissez une **Catégorie à suivre** ; il compte la catégorie et
  ses sous-catégories.

Les chiffres viennent des watchers d'ActivityWatch (`aw-watcher-afk` et
`aw-watcher-window`, ou leurs équivalents Wayland) : l'intégration ne fait que
les lire.

## Avant de commencer

ActivityWatch n'écoute que sur l'ordinateur lui-même (`127.0.0.1`). Pour que
Gladys puisse le lire, sur chaque ordinateur :

1. Quittez ActivityWatch.
2. Ouvrez le fichier de configuration de son serveur, `config.toml`
   (créez-le s'il n'existe pas) :
   - Linux : `~/.config/activitywatch/aw-server-rust/config.toml` ;
   - Windows : `%LOCALAPPDATA%\activitywatch\aw-server-rust\config.toml` ;
   - macOS : `~/Library/Application Support/activitywatch/aw-server-rust/config.toml`.
3. Ajoutez ces lignes, puis relancez ActivityWatch :

   ```toml
   address = "0.0.0.0"
   port = 5600

   [auth]
   api_key = "choisissez-une-longue-cle-aleatoire"
   ```

4. Autorisez le port TCP 5600 dans le pare-feu de l'ordinateur, idéalement
   depuis l'adresse de Gladys seulement.

La partie `[auth]` est facultative (ActivityWatch 0.14 ou plus récent), mais
recommandée : sans elle, n'importe qui sur votre réseau peut lire votre
activité. Donnez la même clé à tous les ordinateurs. L'ancien serveur Python
(`aw-server`) utilise `aw-server/aw-server.toml` avec `host = "0.0.0.0"` sous
`[server]`, sans clé.

## Configuration

1. Ouvrez l'onglet **Configuration** de l'intégration.
2. **Adresses des serveurs** : l'adresse de chaque ordinateur où tourne
   ActivityWatch, séparées par des virgules (`192.168.1.30, 192.168.1.31`).
   Le port est 5600 par défaut ; `http://192.168.1.30:5600` fonctionne aussi.
3. **Clé d'API (facultative)** : l'`api_key` de la partie `[auth]`, si vous
   en avez défini une.
4. Options : la **catégorie à suivre** (telle que nommée dans l'interface web
   d'ActivityWatch, `Work` ou `Work > Programming`), **Publier le titre de la
   fenêtre**, l'**intervalle de rafraîchissement** (30 secondes par défaut, de
   10 secondes à 1 minute), la **langue des textes** (noms des
   fonctionnalités, fixés à l'ajout de l'appareil, et messages).
5. Enregistrez, puis ajoutez les ordinateurs depuis l'onglet **Découverte**.

L'action **Tester la connexion** lit les serveurs tout de suite et liste les
ordinateurs trouvés. Les catégories sont celles enregistrées dans l'interface
web d'ActivityWatch (**Settings → Categories**) : si elles n'ont jamais été
enregistrées, enregistrez-les une fois là-bas.

## Scènes

Déclencheurs, dans la catégorie **Intégrations** de l'éditeur de scènes
(Gladys 5.1 ou plus récent), pour un ordinateur ou pour tous :

- **Retour à l'ordinateur** : un ordinateur est de nouveau utilisé après une
  pause, ou allumé. Variables : ordinateur, minutes d'absence, application.
- **Absent de l'ordinateur** : un ordinateur n'a plus reçu de saisie depuis
  un moment, ou est éteint. Variables : ordinateur, minutes de la session,
  minutes d'activité aujourd'hui, éteint.

Action :

- **Lire l'activité de l'ordinateur** : si un ordinateur (ou l'un d'eux) est
  utilisé, son application et son temps d'activité du jour, en une phrase pour
  un message ou une annonce vocale (« desk-pc utilisé (firefox), 2 h 10
  d'activité aujourd'hui »), avec les chiffres en variables pour les actions
  suivantes.

Un seuil (« plus de 3 heures d'écran aujourd'hui ») est une condition de
scène sur la fonctionnalité **Temps d'activité aujourd'hui**.

## Tableau de bord

Le widget **Ordinateurs** affiche le temps d'activité du jour, le temps de la
catégorie choisie, un graphique en barres des 7 derniers jours et une ligne
par ordinateur (utilisé avec son application, inactif, éteint). Il montre
tous les ordinateurs ou celui que vous choisissez, et la catégorie, le
graphique et l'application peuvent être masqués dans les réglages du widget.

## Limites

- Lecture seule : l'intégration n'écrit jamais dans ActivityWatch.
- « Aujourd'hui » commence à minuit dans le fuseau horaire de Gladys, pas au
  décalage de « début de journée » de l'interface web d'ActivityWatch (4 h
  par défaut) : les temps peuvent différer de l'interface web tôt le matin.
- Le temps d'activité est le temps au clavier (watcher AFK) ; le temps de la
  catégorie compte les fenêtres pendant ce temps, comme l'interface web.
- Un serveur ActivityWatch tourne en général sur l'ordinateur qu'il observe :
  quand il ne répond plus après avoir répondu une fois, ses ordinateurs sont
  affichés absents, pas en erreur. Un serveur qui n'a jamais répondu est une
  erreur.
- Chaque lecture coûte une requête par serveur, une par watcher d'un
  ordinateur utilisé, et les totaux du jour une fois par minute au plus :
  léger pour le serveur.
- Testé contre un vrai serveur ActivityWatch (aw-server-rust 0.14.5) avec des
  événements écrits comme le font les watchers, pas encore sur beaucoup de
  postes : **vos retours sont les bienvenus**.

## Dépannage

- **Pas de réponse** : ActivityWatch n'écoute que sur `127.0.0.1` (voir
  « Avant de commencer »), le pare-feu bloque le port 5600, ou l'ordinateur
  est éteint.
- **Clé d'API refusée** : recopiez l'`api_key` de la partie `[auth]` ; elle
  doit être la même sur tous les serveurs.
- **Cette adresse ne répond pas comme ActivityWatch** : vérifiez l'adresse
  et le port.
- **Aucun ordinateur trouvé** : les watchers ne tournent pas sur cet
  ordinateur (l'icône d'ActivityWatch dans la barre des tâches les lance).
- Les journaux de l'intégration (Intégrations → ActivityWatch → Journaux) en
  disent plus ; `LOG_LEVEL=debug` montre chaque lecture.

## Retours

Vos retours sont les bienvenus : ouvrez une issue sur
<https://github.com/guim31/gladys-activitywatch/issues> ou écrivez sur le
forum Gladys.
