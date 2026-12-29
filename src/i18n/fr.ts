import type { Strings } from "./en";

/* French typography: a narrow no-break space (U+202F) before ? ! ; and a
 * no-break space (U+00A0) before : and inside « ». */
export const fr: Strings = {
  location: "Calgary, Alberta",
  meta: {
    siteTitle: "Barbara Straka — Peintures originales",
    description:
      "Peintures originales, nature et abstraction, directement de l’atelier de l’artiste.",
  },
  layout: {
    retry: "Réessayer",
    loading: "Chargement…",
    photoFailed: "Impossible de charger le tableau.",
    formFailed: "Le formulaire ne s’est pas chargé. Rien n’a été envoyé.",
    copyBeforeReload: "Copiez votre texte avant de recharger la page.",
    skip: "Aller au contenu",
    home: "Accueil — retour à la galerie",
    nav: "Principal",
    collection: "Collection",
    about: "À propos",
    notifyMe: "Me prévenir",
    privacy: "Confidentialité",
    privacyNote: "Aucun traceur publicitaire",
    install: "Installer l’application de la galerie",
    credits: "Crédits",
    language: "Langue",
    readIn: "Lire ce site en français",
    noThanks: "Non merci",
  },
  notify: {
    close: "Fermer les alertes",
    title: "Ne manquez aucun nouveau tableau",
    body: "Recevez un courriel quand un nouveau tableau est accroché ou qu’un événement se prépare. Désabonnez-vous à tout moment, en un clic.",
    email: "Adresse courriel",
    join: "Rejoindre la liste",
    leave: "Quitter la liste",
  },
  notifyClient: {
    badEmail: "Cette adresse semble incorrecte — vérifiez-la et réessayez.",
    joining: "Inscription…",
    checkInbox:
      "Consultez votre boîte de réception — un clic suffit pour confirmer.",
    finishCheck:
      "Encore une étape — terminez la vérification rapide ci-dessus, puis réessayez.",
    failed: "Ça n’a pas marché — réessayez dans un moment.",
    typeFirst: "Entrez d’abord l’adresse, puis touchez « Quitter la liste ».",
    leaving: "Désinscription…",
    left: "C’est fait — cette adresse a été retirée de la liste.",
    copied: "Copié.",
    copyFailed: "Copie impossible — sélectionnez plutôt le texte.",
    tapToCopy: "Touchez pour copier ce message",
  },
  home: {
    tagline: "Originaux nature et abstraits, peints à la main",
    headline: "Des tableaux originaux, tout droit de l’atelier",
    lede: "Des originaux nature et abstraits, peints à la main et vendus directement par l’atelier.",
    browse: "Parcourir la collection",
    getNotified: "Recevoir les nouvelles œuvres par courriel",
    points: [
      ["Originaux et reproductions", "peints une fois, imprimés sur commande"],
      ["En direct", "de l’atelier, sans commission de galerie"],
      ["Expédition soignée", "organisée ensemble après l’achat"],
    ],
    aboutEyebrow: "De l’atelier",
    aboutTitle: (place: string) => `Peint à ${place}`,
    about: [
      "Barbara Straka peint la nature et l’abstraction dans son atelier de Calgary — lumière des prairies, eaux calmes et études de couleur, quelque part entre paysage et émotion. Chaque pièce présentée ici est d’abord un original — la plupart existent aussi en reproduction.",
      "Tout se vend ici directement par l’atelier : le prix affiché est le prix complet, et l’expédition s’organise ensemble après l’achat. Pour vous renseigner sur une pièce, ouvrez-la et touchez <strong>Ça vous intéresse ?</strong> — votre mot arrive directement à l’artiste.",
    ],
  },
  browse: {
    saved: "Favoris",
    hint: "Touchez le cœur près d’une œuvre pour la garder ici sur cet appareil.",
    heart: "Favori",
    previous: "Œuvre précédente",
    next: "Œuvre suivante",
    compare: "Comparer dans cette pièce",
    view: "Voir l’œuvre",
    detail: "Photo de détail",
    error: "Impossible de charger la photo. Réessayez.",
  },
  gallery: {
    newest: "Dernier tableau",
    ask: "Se renseigner sur cette œuvre →",
    availableLabel: "Tableaux disponibles",
    eyebrow: "La collection",
    title: "Œuvres disponibles",
    count: (n: number) => (n <= 1 ? `${n} œuvre` : `${n} œuvres`),
    soldLabel: "Tableaux vendus",
    soldEyebrow: "Déjà acquises",
    soldTitle: "Ils ont trouvé preneur",
    soldCount: (n: number) =>
      `${n} ${n <= 1 ? "œuvre vendue" : "œuvres vendues"}`,
    new: "Nouveau",
    sold: "Vendu",
  },
  painting: {
    back: "← Retour à la collection",
    fullscreen: (title: string) => `Voir ${title} en plein écran`,
    tapFullscreen: "Touchez pour voir en plein écran",
    lightbox: "Tableau en plein écran",
    closeFullscreen: "Quitter le plein écran",
    eyebrow: "Tableau original · pièce unique",
    print: "Tirage",
    soldNote: "Cette œuvre a trouvé preneur.",
    priceOnRequest: "Prix sur demande — écrivez ci-dessous pour le connaître.",
    buyNow: (price: string) => `Acheter · ${price}`,
    payNote:
      "Carte, Apple Pay ou Google Pay. Vous préférez un virement Interac (Interac e-transfer), sans frais de carte ? Demandez ci-dessous et vous recevrez les détails par courriel.",
    interested: "Ça vous intéresse ?",
    inquiryNeedsJs:
      "Pour envoyer un message, activez JavaScript dans votre navigateur et rechargez cette page.",
    formTitle: "Se renseigner sur ce tableau",
    shipNote: "Expédition organisée avec l’artiste après l’achat.",
    name: "Nom",
    email: "Courriel",
    message: "Message",
    messageLimit: "Veuillez limiter votre message à {limit} caractères.",
    messagePlaceholder: "Bonjour, j’adore cette œuvre…",
    send: "Envoyer la demande",
    roomShow: "Voir dans une pièce",
    roomHide: "Voir le tableau",
    roomAlt: (title: string) => `${title} au-dessus d’un canapé dans un salon`,
    roomTrue: "Taille réelle",
    wallTitle: "Essayez-le sur votre mur",
    wallCamera: "Aperçu avec la caméra",
    wallManual:
      "Utilisez la caméra ou une photo de votre mur. La galerie ne reçoit pas vos images.",
    wallShare: "Partager l’aperçu",
    wallSave: "Enregistrer l’aperçu",
    wallShareFailed: "Impossible d’exporter l’aperçu. Veuillez réessayer.",
    wallPlace:
      "Déplacez le tableau et ajustez sa taille. L’échelle est approximative.",
    wallSize: "Taille du tableau",
    wallPhoto: "Choisir une photo",
    wallBlocked: "Caméra indisponible. Choisissez une photo de votre mur.",
    wallInvalid: "Impossible d’ouvrir cette photo. Choisissez-en une autre.",
    wallQuickLook:
      "Si le tableau apparaît au sol, faites-le glisser sur le mur.",
    wallTouch:
      "Affiché à peu près en taille réelle. Touchez <strong>Voir sur votre mur</strong>, puis pointez votre téléphone là où il serait accroché.",
    previewTitle: "Aperçu 3D",
    dragToRotate: "Faites glisser le tableau pour le faire pivoter.",
    loading3D: "Chargement de l’aperçu 3D…",
    failed3D: "Impossible de charger l’aperçu 3D.",
    frontView: "Vue de face",
    resetView: "Réinitialiser la vue",
    machineNote: "Titre et description traduits automatiquement de l’anglais.",
    wallScan:
      "Scannez ce code avec votre téléphone pour essayer le tableau sur votre mur.",
  },
  paintingClient: {
    sending: "Envoi…",
    sent: "Merci — votre mot a été envoyé à l’artiste.",
    unsentChanges: "Vos modifications n’ont pas été envoyées.",
    earlierSent:
      "Votre message précédent a été envoyé. Envoyez à nouveau le message pour transmettre vos modifications.",
    queuedFailed:
      "Un message enregistré n’a pas pu être envoyé. Veuillez le renvoyer.",
    queuedExpired:
      "Un message a expiré au bout de 30 jours sans avoir été envoyé. Veuillez le renvoyer.",
    savedOffline:
      "Message enregistré sur cet appareil. L’envoi sera retenté automatiquement lorsque vous serez en ligne.",
    checkUnavailable:
      "La vérification antispam n’a pas pu se charger. Vérifiez votre connexion ou votre bloqueur de contenu, puis réessayez.",
    finishCheck:
      "Encore une étape — terminez la vérification rapide ci-dessus, puis touchez de nouveau « Envoyer la demande ».",
    failed:
      "L’envoi n’a pas abouti — vérifiez votre adresse courriel et réessayez.",
    askQuestion: "Poser une question",
    openingCheckout: "Ouverture du paiement sécurisé…",
    checkoutUnavailable:
      "Le paiement n’est pas disponible pour le moment. Veuillez réessayer.",
    viewOnWall: "Voir sur votre mur",
    arMove: "Déplacez lentement votre téléphone",
    arStuck: "Visez le sol un instant",
    arAim: "Visez le mur",
    arTap: "Touchez pour l'accrocher ici",
    arClose: "Fermer",
    arHint: "Visez un interrupteur ou une prise du mur",
    arFailed: "La vue sur le mur ne s'est pas ouverte. Veuillez réessayer.",
    arTryFallback: "Réessayer avec la solution de secours",
    share: "Partager ce tableau",
    copyLink: "Copier le lien de ce tableau",
    copied: "Copié.",
    shareFailed: "Partage impossible — réessayez.",
    copyFailed:
      "Copie impossible — maintenez le doigt sur la barre d’adresse pour copier le lien.",
  },
  privacy: {
    title: "Confidentialité",
    description: "Comment cette galerie traite vos renseignements.",
    intro:
      "Barbara Straka tient cette galerie à Calgary, en Alberta. Vous pouvez la visiter sans compte. La galerie ne vend pas vos renseignements personnels et n’utilise pas de traceurs publicitaires.",
    sections: [
      {
        heading: "Visite de la galerie",
        paragraphs: [
          "Cloudflare héberge le site. Cloudflare Web Analytics mesure les pages vues et donne des statistiques sur les sites de provenance, les pays et les types d’appareils sans utiliser de témoins. Un témoin sert à la connexion à l’atelier privé.",
          "Votre navigateur peut garder vos favoris, la langue choisie, des pages et des images sur cet appareil. L’aperçu sur votre mur utilise la caméra avec votre permission et peut ouvrir la visionneuse d’Apple ou de Google. La galerie ne reçoit aucune image de la caméra.",
          "Cloudflare Turnstile vérifie votre adresse IP et des données sur votre navigateur pour filtrer le pourriel dans les formulaires. Pour corriger les erreurs, le site peut consigner la page, le navigateur, l’identifiant de la requête et les détails de l’erreur. Un nettoyage périodique supprime les entrées de plus de 90 jours.",
        ],
      },
      {
        heading: "Messages et achats",
        paragraphs: [
          "Le formulaire recueille votre nom, votre adresse courriel, votre message, le titre du tableau et la langue de la page. Resend transmet votre demande à Barbara par courriel pour qu’elle puisse vous répondre. En cas d’échec, votre navigateur peut conserver le message et réessayer. Effacer les données du site peut supprimer les messages en attente.",
          "La galerie garde une copie de secours dans sa base de données. À chaque nouvelle demande, le site tente de supprimer les copies de plus de 24 heures pour les messages envoyés et de plus de 30 jours pour les autres. Des copies peuvent subsister plus longtemps, y compris dans les courriels.",
          "N’inscrivez pas de numéro de carte dans vos messages. Si le paiement en ligne est proposé, Stripe le traite sur sa propre page et transmet vos coordonnées et votre adresse de livraison à Barbara pour l’envoi de votre commande.",
        ],
      },
      {
        heading: "Nouvelles par courriel",
        paragraphs: [
          "Si vous vous inscrivez ou si Barbara vous invite, Resend vous envoie un lien de confirmation. Le site ajoute votre adresse à la liste dans Resend après confirmation. Pour ne plus recevoir de nouvelles sur les tableaux et les événements, utilisez le lien de désabonnement dans une infolettre ou choisissez « Quitter la liste » sous « Me prévenir ».",
        ],
      },
      {
        heading: "Où vont vos renseignements",
        paragraphs: [
          "Resend conserve les données des courriels aux États-Unis. Cloudflare et Google, qui fournit la boîte Gmail de Barbara, peuvent aussi traiter des données hors du Canada, notamment aux États-Unis.",
          "Communiquez avec Barbara pour toute question sur la confidentialité, pour demander l’accès à vos renseignements ou leur correction, ou pour obtenir les politiques de la galerie sur les services utilisés à l’extérieur du Canada.",
        ],
      },
    ],
    reply:
      "Si vous avez reçu un courriel de la galerie, vous pouvez y répondre pour joindre Barbara.",
    contact: "Utiliser le formulaire de l’un des tableaux disponibles",
  },
  credits: {
    title: "Crédits",
    description:
      "Les logiciels et polices libres avec lesquels cette galerie est construite, et leurs licences.",
    intro:
      "Cette galerie est construite avec des logiciels et des polices libres et gratuits. Leurs auteurs demandent que leurs licences les accompagnent ; les voici donc, avec nos remerciements.",
    licenceNote:
      "Les textes des licences sont en anglais, tels que leurs auteurs les ont écrits.",
    uses: {
      fraunces: "La police des titres et des noms de tableaux.",
      caveat:
        "L’écriture manuscrite de la signature et de la note de l’atelier.",
      three: "Construit le modèle 3D derrière « Voir sur votre mur ».",
      modelViewer: "Affiche le tableau sur votre mur en réalité augmentée.",
      lit: "Intégré à <model-viewer>.",
      astro:
        "Construit le site et fait grandir chaque tableau jusqu’à sa page.",
      zod: "Vérifie les données de l’atelier à leur arrivée.",
      qrcode: "Dessine les cartes QR imprimables de l’atelier.",
    },
  },
  thanks: {
    title: "Merci",
    description: "Votre tableau est en route.",
    eyebrow: "Paiement reçu",
    heading: "Merci !",
    lede: "Le tableau est à vous. Stripe vous a envoyé votre reçu par courriel, et Barbara Straka vous écrira au sujet de l’expédition.",
    back: "Retour à la galerie",
  },
  notFound: {
    title: "Page introuvable",
    description:
      "Cette page n’existe pas. Parcourez plutôt la collection de peintures originales.",
    eyebrow: "Décroché — 404",
    heading: "Ce mur est vide.",
    body: "La page que vous cherchez n’est pas ici — elle a peut-être été déplacée. La collection, c’est par ici :",
    browse: "Parcourir la collection",
  },
  emailPages: {
    heading: "Alertes nouveaux tableaux",
    working: "Un instant…",
    back: "Retour à la galerie",
    confirmNeedsLink:
      "Cette page a besoin de son lien — inscrivez-vous depuis n’importe quelle fenêtre « Me prévenir », puis touchez le courriel que nous vous envoyons.",
    confirmed: "Vous êtes sur la liste — nouveaux tableaux et événements.",
    confirmFailed:
      "Ce lien n’a pas fonctionné — il date peut-être de plus d’une semaine. Réinscrivez-vous depuis n’importe quelle fenêtre « Me prévenir ».",
    goodbyeNeedsLink:
      "Cette page a besoin de son lien — il se trouve dans chaque courriel annonçant un nouveau tableau.",
    goodbye: "C’est fait — vous ne recevrez plus de courriels.",
    goodbyeFailed:
      "Ce lien n’a pas fonctionné. Essayez le lien de désabonnement du dernier courriel reçu.",
    retry:
      "Nous n’avons pas pu confirmer la modification. Rouvrez le lien du courriel dans une minute.",
    revisited:
      "Revenir sur cette page ne modifie pas vos préférences de courriel.",
  },
  emails: {
    confirmSubject: "Confirmez vos alertes de l’atelier",
    confirm: (url: string) =>
      [
        "Quelqu’un (vous, espérons-le) a demandé à recevoir par courriel",
        "les nouveaux tableaux et événements de l’atelier de Barbara Straka.",
        "",
        "Confirmez ici :",
        url,
        "",
        "Si ce n’était pas vous, ignorez ce message — personne n’est inscrit",
        "sans ce clic.",
      ].join("\n"),
    alreadySubject: "Vous êtes déjà sur la liste de l’atelier",
    already: [
      "Quelqu’un (vous, espérons-le) a demandé à recevoir les courriels",
      "de Barbara Straka sur ses nouveaux tableaux, et cette adresse est déjà inscrite.",
      "Rien à faire — les nouveaux tableaux et événements continueront d’arriver.",
      "",
      "Si ce n’était pas vous, ignorez ce message.",
      "",
      "— Barbara",
    ].join("\n"),
    goodbyeSubject: "Retiré de la liste des nouveaux tableaux",
    goodbye: [
      "C’est fait — vous ne recevrez plus de courriels de l’atelier.",
      "Vous pouvez vous réinscrire quand vous voulez depuis le site.",
      "",
      "— Barbara",
    ].join("\n"),
  },
};
