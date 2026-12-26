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
    skip: "Aller au contenu",
    home: "Accueil — retour à la galerie",
    nav: "Principal",
    collection: "Collection",
    about: "À propos",
    notifyMe: "Me prévenir",
    privacy: "Confidentialité",
    privacyNote: "aucun cookie, aucun traceur",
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
    count: (n: number) =>
      n <= 1 ? `${n} œuvre · pièce unique` : `${n} œuvres · chacune est unique`,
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
    soldNote: "Cette œuvre a trouvé preneur.",
    priceOnRequest: "Prix sur demande — écrivez ci-dessous pour le connaître.",
    buyNow: (price: string) => `Acheter · ${price}`,
    payNote:
      "Carte, Apple Pay ou Google Pay. Vous préférez un virement Interac (Interac e-transfer), sans frais de carte ? Demandez ci-dessous et vous recevrez les détails par courriel.",
    interested: "Ça vous intéresse ?",
    formTitle: "Se renseigner sur ce tableau",
    shipNote: "Expédition organisée avec l’artiste après l’achat.",
    name: "Nom",
    email: "Courriel",
    message: "Message",
    messagePlaceholder: "Bonjour, j’adore cette œuvre…",
    send: "Envoyer la demande",
    roomShow: "Voir dans une pièce",
    roomHide: "Voir le tableau",
    roomAlt: (title: string) => `${title} au-dessus d’un canapé dans un salon`,
    roomTrue: "Taille réelle",
    wallTitle: "Essayez-le sur votre mur",
    openChrome: "Ouvrir dans Chrome",
    wallChrome:
      "Dans Chrome, touchez <strong>Voir sur votre mur</strong> pour voir le tableau en taille réelle.",
    wallQuickLook:
      "Si le tableau apparaît au sol, faites-le glisser sur le mur.",
    wallTouch:
      "Affiché à peu près en taille réelle. Touchez <strong>Voir sur votre mur</strong>, puis pointez votre téléphone là où il serait accroché.",
    previewTitle: "Aperçu 3D",
    dragToRotate: "Faites glisser le tableau pour le faire pivoter.",
    loading3D: "Chargement de l’aperçu 3D…",
    failed3D: "Impossible de charger l’aperçu 3D.",
    retry3D: "Réessayer",
    frontView: "Vue de face",
    resetView: "Réinitialiser la vue",
    machineNote: "Titre et description traduits automatiquement de l’anglais.",
    wallScan:
      "Scannez ceci avec l’appareil photo de votre téléphone, puis touchez <strong>Voir sur votre mur</strong>.",
  },
  paintingClient: {
    sending: "Envoi…",
    sent: "Merci — votre mot a été envoyé à l’artiste.",
    savedOffline:
      "Enregistré — il partira automatiquement dès que vous serez de nouveau en ligne.",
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
      "Cette galerie est tenue par une seule artiste, à Calgary, en Alberta. Elle respecte la loi albertaine sur la protection des renseignements personnels (Personal Information Protection Act, PIPA).",
    collectedTitle: "Ce qui est recueilli",
    collected: [
      [
        "Statistiques globales :",
        "Cloudflare Web Analytics, qui ne dépose aucun cookie et ne suit personne individuellement.",
      ],
      [
        "Demandes :",
        "le nom, l’adresse courriel et le message que vous saisissez dans le formulaire d’un tableau — envoyés par courriel directement à l’artiste pour qu’elle puisse vous répondre, et conservés brièvement dans la base de données du site comme copie de secours en cas d’échec d’envoi (supprimés au bout de 24 heures après remise, ou jusqu’à 30 jours si l’envoi échoue pour ne perdre aucun message).",
      ],
      [
        "Achats :",
        "les paiements par carte, Apple Pay et Google Pay se font sur la page sécurisée de Stripe ; les données de carte n’atteignent jamais ce site. Stripe transmet votre nom, votre courriel, votre téléphone et votre adresse de livraison pour que le tableau puisse vous être expédié.",
      ],
      [
        "Alertes aux acheteurs :",
        "la liste de diffusion est conservée chez notre service d’envoi de courriels (Resend), pas dans la base de données du site — et seules les adresses qui ont touché le courriel de confirmation y figurent ; personne n’y est ajouté à son insu. Un courriel par nouveau tableau ou événement ; chaque courriel contient un lien de désabonnement en un clic, et la fenêtre « Me prévenir » a un bouton « Quitter la liste ».",
      ],
      [
        "Anti-spam :",
        "les formulaires d’achat et de courriel utilisent Cloudflare Turnstile, qui vérifie discrètement que vous êtes humain. Pas d’énigmes, pas de cookies de suivi.",
      ],
    ],
    notTitle: "Ce qui n’est pas recueilli",
    not: "Aucun compte, aucun traceur publicitaire, aucun suivi entre sites, aucune vente de renseignements personnels.",
    choicesTitle: "Vos choix",
    choices:
      "Pour ne plus recevoir les alertes, utilisez le lien de désabonnement au bas de n’importe quel courriel, ou quittez la liste depuis la boîte d’inscription de n’importe quelle page. Pour toute question sur la confidentialité, écrivez à l’artiste : elle s’en occupera personnellement.",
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
    confirmedTitle: "Vous êtes sur la liste",
    confirmNeedsLink:
      "Cette page a besoin de son lien — inscrivez-vous depuis n’importe quelle fenêtre « Me prévenir », puis touchez le courriel que nous vous envoyons.",
    confirmed: "Vous êtes sur la liste — nouveaux tableaux et événements.",
    confirmFailed:
      "Ce lien n’a pas fonctionné — il date peut-être de plus d’une semaine. Réinscrivez-vous depuis n’importe quelle fenêtre « Me prévenir ».",
    goodbyeTitle: "Désabonnement",
    goodbyeNeedsLink:
      "Cette page a besoin de son lien — il se trouve dans chaque courriel annonçant un nouveau tableau.",
    goodbye: "C’est fait — vous ne recevrez plus de courriels.",
    goodbyeFailed:
      "Ce lien n’a pas fonctionné — vous n’êtes sans doute déjà plus sur la liste.",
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
