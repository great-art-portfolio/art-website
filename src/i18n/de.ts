import type { Strings } from "./en";

export const de: Strings = {
  location: "Calgary, Alberta",
  meta: {
    siteTitle: "Barbara Straka — Originalgemälde",
    description:
      "Originale Natur- und abstrakte Gemälde, direkt aus dem Atelier der Künstlerin.",
  },
  layout: {
    retry: "Erneut versuchen",
    loading: "Wird geladen…",
    photoFailed: "Das Bild konnte nicht geladen werden.",
    formFailed: "Das Formular wurde nicht geladen. Es wurde nichts gesendet.",
    copyBeforeReload: "Kopieren Sie Ihren Text, bevor Sie die Seite neu laden.",
    skip: "Zum Inhalt springen",
    home: "Startseite — zurück zur Galerie",
    nav: "Hauptmenü",
    collection: "Sammlung",
    about: "Über",
    notifyMe: "Benachrichtigen",
    privacy: "Datenschutz",
    privacyNote: "Kein Werbetracking",
    install: "Galerie-App installieren",
    credits: "Credits",
    language: "Sprache",
    readIn: "Diese Seite auf Deutsch lesen",
    noThanks: "Nein, danke",
  },
  notify: {
    close: "Benachrichtigungen schließen",
    title: "Kein neues Gemälde verpassen",
    body: "Erhalten Sie eine E-Mail, wenn ein neues Gemälde aufgehängt wird oder eine Veranstaltung ansteht. Jederzeit mit einem Klick abbestellbar.",
    email: "E-Mail-Adresse",
    join: "Eintragen",
    leave: "Austragen",
  },
  notifyClient: {
    badEmail:
      "Diese E-Mail-Adresse sieht nicht richtig aus — bitte prüfen und erneut versuchen.",
    joining: "Wird eingetragen…",
    checkInbox:
      "Schauen Sie in Ihr Postfach — ein Klick genügt zur Bestätigung.",
    finishCheck:
      "Noch ein Schritt — schließen Sie die kurze Prüfung oben ab und versuchen Sie es dann erneut.",
    failed:
      "Das hat nicht geklappt — bitte versuchen Sie es gleich noch einmal.",
    typeFirst: "Geben Sie zuerst die Adresse ein, dann „Austragen“.",
    leaving: "Wird ausgetragen…",
    left: "Erledigt — diese Adresse steht nicht mehr auf der Liste.",
    copied: "Kopiert.",
    copyFailed: "Kopieren nicht möglich — markieren Sie stattdessen den Text.",
    tapToCopy: "Tippen, um diese Nachricht zu kopieren",
  },
  home: {
    tagline: "Natur- und abstrakte Originale, von Hand gemalt",
    headline: "Original\u00adgemälde, direkt aus dem Atelier",
    lede: "Natur- und abstrakte Originale, von Hand gemalt und direkt aus dem Atelier verkauft.",
    browse: "Zur Sammlung",
    getNotified: "Über neue Werke informiert werden",
    points: [
      ["Originale & Drucke", "einmal gemalt, auf Bestellung gedruckt"],
      ["Direkt", "aus dem Atelier, ohne Galerieaufschlag"],
      ["Sorgfältig versandt", "nach dem Kauf gemeinsam abgestimmt"],
    ],
    aboutEyebrow: "Aus dem Atelier",
    aboutTitle: (place: string) => `Gemalt in ${place}`,
    about: [
      "Barbara Straka malt Natur und Abstraktion in ihrem Atelier in Calgary — Prärielicht, stilles Wasser und Farbstudien, die irgendwo zwischen Landschaft und Gefühl liegen. Jedes Stück hier beginnt als Original — die meisten gibt es auch als Druck.",
      "Alles hier wird direkt aus dem Atelier verkauft: Der angegebene Preis ist der volle Preis, und der Versand wird nach dem Kauf gemeinsam abgestimmt. Um nach einem Werk zu fragen, öffnen Sie es und tippen Sie auf <strong>Interesse?</strong> — Ihre Nachricht geht direkt an die Künstlerin.",
    ],
  },
  browse: {
    saved: "Favoriten",
    hint: "Tippe auf das Herz neben einem Bild, um es hier auf diesem Gerät zu speichern.",
    heart: "Favorit",
    previous: "Vorheriges Bild",
    next: "Nächstes Bild",
    compare: "In diesem Raum vergleichen",
    view: "Bild ansehen",
    detail: "Detailfoto",
    error: "Das Foto konnte nicht geladen werden. Bitte erneut versuchen.",
  },
  gallery: {
    newest: "Neuestes Gemälde",
    ask: "Nach diesem Werk fragen →",
    availableLabel: "Verfügbare Gemälde",
    eyebrow: "Die Sammlung",
    title: "Verfügbare Werke",
    count: (n: number) => (n === 1 ? `${n} Werk` : `${n} Werke`),
    soldLabel: "Verkaufte Gemälde",
    soldEyebrow: "In Sammlungen",
    soldTitle: "Haben ein Zuhause gefunden",
    soldCount: (n: number) => `${n} ${n === 1 ? "Werk" : "Werke"} verkauft`,
    new: "Neu",
    sold: "Verkauft",
  },
  painting: {
    back: "← Zurück zur Sammlung",
    fullscreen: (title: string) => `${title} im Vollbild ansehen`,
    tapFullscreen: "Tippen für Vollbild",
    lightbox: "Gemälde im Vollbild",
    closeFullscreen: "Vollbild schließen",
    eyebrow: "Originalgemälde · Unikat",
    print: "Kunstdruck",
    soldNote: "Dieses Werk hat ein Zuhause gefunden.",
    priceOnRequest:
      "Preis auf Anfrage — schreiben Sie unten eine kurze Nachricht.",
    buyNow: (price: string) => `Jetzt kaufen · ${price}`,
    payNote:
      "Karte, Apple Pay oder Google Pay. Lieber per Interac e-transfer (kanadische Banküberweisung), ohne Kartengebühren? Fragen Sie unten, und Sie erhalten die Details per E-Mail.",
    interested: "Interesse?",
    inquiryNeedsJs:
      "Um eine Nachricht zu senden, aktivieren Sie JavaScript in Ihrem Browser und laden Sie diese Seite neu.",
    formTitle: "Nach diesem Gemälde fragen",
    shipNote: "Der Versand wird nach dem Kauf mit der Künstlerin abgestimmt.",
    name: "Name",
    email: "E-Mail",
    message: "Nachricht",
    messageLimit:
      "Bitte kürzen Sie Ihre Nachricht auf höchstens {limit} Zeichen.",
    messagePlaceholder: "Hallo, dieses Bild gefällt mir sehr…",
    send: "Anfrage senden",
    roomShow: "Im Raum ansehen",
    roomHide: "Gemälde zeigen",
    roomAlt: (title: string) => `${title} über einem Sofa im Wohnzimmer`,
    roomTrue: "Echte Größe",
    wallTitle: "An Ihrer Wand ausprobieren",
    wallCamera: "Kameravorschau",
    wallManual:
      "Nutzen Sie die Kamera oder ein Foto Ihrer Wand. Die Galerie erhält Ihre Bilder nicht.",
    wallShare: "Vorschau teilen",
    wallSave: "Vorschau speichern",
    wallShareFailed:
      "Die Vorschau konnte nicht exportiert werden. Versuchen Sie es erneut.",
    wallPlace:
      "Verschieben Sie das Bild und passen Sie die Größe an. Der Maßstab ist ungefähr.",
    wallSize: "Bildgröße",
    wallPhoto: "Foto auswählen",
    wallBlocked: "Kamera nicht verfügbar. Wählen Sie ein Foto Ihrer Wand.",
    wallInvalid: "Das Foto ließ sich nicht öffnen. Wählen Sie ein anderes.",
    wallQuickLook:
      "Falls das Bild auf dem Boden erscheint, ziehen Sie es an die Wand.",
    wallTouch:
      "Ungefähr in Originalgröße dargestellt. Tippen Sie auf <strong>An Ihrer Wand ansehen</strong> und richten Sie Ihr Handy dorthin, wo es hängen würde.",
    previewTitle: "3D-Ansicht",
    dragToRotate: "Zum Drehen am Bild ziehen.",
    loading3D: "3D-Ansicht wird geladen…",
    failed3D: "Die 3D-Ansicht konnte nicht geladen werden.",
    frontView: "Vorderansicht",
    resetView: "Zurücksetzen",
    machineNote:
      "Titel und Beschreibung wurden automatisch aus dem Englischen übersetzt.",
    wallScan:
      "Scannen Sie den Code mit Ihrem Handy, um das Bild an Ihrer Wand zu sehen.",
  },
  paintingClient: {
    sending: "Wird gesendet…",
    sent: "Danke — Ihre Nachricht wurde an die Künstlerin gesendet.",
    unsentChanges: "Ihre Änderungen wurden noch nicht gesendet.",
    earlierSent:
      "Ihre vorherige Nachricht wurde gesendet. Senden Sie die Nachricht erneut, um die Änderungen zu übermitteln.",
    queuedFailed:
      "Eine gespeicherte Nachricht konnte nicht gesendet werden. Bitte sende sie erneut.",
    queuedExpired:
      "Eine Nachricht ist nach 30 Tagen abgelaufen, ohne gesendet zu werden. Bitte sende sie erneut.",
    savedOffline:
      "Auf diesem Gerät gespeichert. Sobald Sie online sind, versuchen wir es automatisch erneut.",
    checkUnavailable:
      "Die Spamprüfung konnte nicht geladen werden. Prüfe deine Verbindung oder deinen Inhaltsblocker und versuche es erneut.",
    finishCheck:
      "Noch ein Schritt — schließen Sie die kurze Prüfung oben ab und tippen Sie dann erneut auf „Anfrage senden“.",
    failed:
      "Das hat nicht geklappt — prüfen Sie Ihre E-Mail-Adresse und versuchen Sie es erneut.",
    askQuestion: "Eine Frage stellen",
    openingCheckout: "Sichere Kasse wird geöffnet…",
    checkoutUnavailable:
      "Die Kasse ist gerade nicht verfügbar. Bitte versuchen Sie es erneut.",
    viewOnWall: "An Ihrer Wand ansehen",
    arMove: "Bewegen Sie das Handy langsam",
    arStuck: "Zielen Sie kurz auf den Boden",
    arAim: "Richten Sie das Handy auf die Wand",
    arTap: "Tippen, um es hier aufzuhängen",
    arClose: "Schließen",
    arHint: "Zielen Sie auf einen Schalter oder eine Steckdose an der Wand",
    arFailed:
      "Die Wandansicht ließ sich nicht öffnen. Bitte versuchen Sie es erneut.",
    arTryFallback: "Erneut mit Ersatzansicht versuchen",
    share: "Dieses Gemälde teilen",
    copyLink: "Link zu diesem Gemälde kopieren",
    copied: "Kopiert.",
    shareFailed: "Teilen nicht möglich — bitte erneut versuchen.",
    copyFailed:
      "Kopieren nicht möglich — halten Sie die Adressleiste gedrückt, um den Link zu kopieren.",
  },
  privacy: {
    title: "Datenschutz",
    description: "Wie diese Galerie mit Ihren Daten umgeht.",
    intro:
      "Barbara Straka führt diese Galerie in Calgary, Alberta. Für Ihren Besuch brauchen Sie kein Konto. Die Galerie verkauft keine personenbezogenen Daten und nutzt kein Werbetracking.",
    sections: [
      {
        heading: "Besuch der Galerie",
        paragraphs: [
          "Cloudflare hostet die Website. Cloudflare Web Analytics erstellt ohne Cookies Statistiken zu Seitenaufrufen, verweisenden Websites, Ländern und Gerätetypen. Die Anmeldung im privaten Atelier verwendet ein Cookie.",
          "Ihr Browser kann Favoriten, Sprachwahl, Seiten und Bilder auf diesem Gerät speichern. Die Wandvorschau nutzt mit Ihrer Erlaubnis die Kamera und öffnet gegebenenfalls die Ansicht von Apple oder Google. Die Galerie erhält keine Kamerabilder.",
          "Cloudflare Turnstile prüft Ihre IP-Adresse und Browserdaten, um Spam in Formularen zu erkennen. Zur Fehlersuche kann die Website Seite, Browser, Anfragekennung und Fehlerdetails protokollieren. Bei der regelmäßigen Bereinigung werden Einträge gelöscht, die älter als 90 Tage sind.",
        ],
      },
      {
        heading: "Nachrichten und Käufe",
        paragraphs: [
          "Das Anfrageformular erfasst Ihren Namen, Ihre E-Mail-Adresse, Ihre Nachricht, den Bildtitel und die Sprache der Seite. Resend leitet die Anfrage per E-Mail an Barbara weiter, damit sie Ihnen antworten kann. Schlägt der Versand fehl, kann Ihr Browser die Nachricht speichern und es erneut versuchen. Beim Löschen der Websitedaten können ungesendete Nachrichten verloren gehen.",
          "Die Galerie speichert eine Sicherungskopie in ihrer Datenbank. Bei jeder neuen Anfrage versucht die Website, Kopien gesendeter Nachrichten nach 24 Stunden und alle übrigen nach 30 Tagen zu löschen. Kopien können länger erhalten bleiben, auch in E-Mails.",
          "Bitte senden Sie keine Kartendaten in Nachrichten. Wenn eine Onlinezahlung angeboten wird, wickelt Stripe sie auf einer eigenen Seite ab und übermittelt Barbara die Kontakt- und Versanddaten für Ihre Bestellung.",
        ],
      },
      {
        heading: "Neuigkeiten per E-Mail",
        paragraphs: [
          "Wenn Sie sich anmelden oder Barbara Sie einlädt, schickt Resend Ihnen einen Bestätigungslink. Nach der Bestätigung trägt die Website Ihre Adresse in die Liste bei Resend ein. Zum Abbestellen von Nachrichten über Bilder und Veranstaltungen nutzen Sie den Abmeldelink im Newsletter oder wählen unter „Benachrichtigen“ die Option „Austragen“.",
        ],
      },
      {
        heading: "Wo Ihre Daten verarbeitet werden",
        paragraphs: [
          "Resend speichert E-Mail-Daten in den USA. Auch Cloudflare und Google als Anbieter von Barbaras Gmail-Postfach können Daten außerhalb Kanadas verarbeiten, unter anderem in den USA.",
          "Wenden Sie sich an Barbara, wenn Sie Fragen zum Datenschutz haben, Auskunft über Ihre Daten oder deren Berichtigung wünschen oder die Richtlinien der Galerie zu Diensten außerhalb Kanadas anfordern möchten.",
        ],
      },
    ],
    reply:
      "Wenn Sie eine E-Mail der Galerie erhalten haben, können Sie Barbara darüber antworten.",
    contact: "Zum Anfrageformular eines verfügbaren Bildes",
  },
  credits: {
    title: "Credits",
    description:
      "Die Open-Source-Software und Schriften, mit denen diese Galerie gebaut ist, und ihre Lizenzen.",
    intro:
      "Diese Galerie ist mit freier Open-Source-Software und freien Schriften gebaut. Ihre Urheber bitten darum, dass ihre Lizenzen sie begleiten — hier sind sie, mit Dank.",
    licenceNote:
      "Die Lizenztexte sind auf Englisch, so wie ihre Autoren sie geschrieben haben.",
    uses: {
      fraunces: "Die Schrift für Überschriften und Gemäldetitel.",
      caveat: "Die Handschrift in der Signatur und der Atelier-Notiz.",
      three: "Erzeugt das 3D-Modell hinter „An Ihrer Wand ansehen“.",
      modelViewer: "Zeigt das Gemälde in Augmented Reality an Ihrer Wand.",
      lit: "In <model-viewer> enthalten.",
      astro:
        "Baut die Website und lässt jedes Gemälde in seine Seite hineinwachsen.",
      zod: "Prüft die Daten des Ateliers beim Eingang.",
      qrcode: "Zeichnet die druckbaren QR-Karten des Ateliers.",
    },
  },
  thanks: {
    title: "Vielen Dank",
    description: "Ihr Gemälde ist unterwegs.",
    eyebrow: "Zahlung erhalten",
    heading: "Vielen Dank!",
    lede: "Das Gemälde gehört Ihnen. Stripe hat Ihnen die Quittung per E-Mail geschickt, und Barbara Straka meldet sich per E-Mail wegen des Versands.",
    back: "Zurück zur Galerie",
  },
  notFound: {
    title: "Nicht gefunden",
    description:
      "Diese Seite gibt es nicht. Sehen Sie sich stattdessen die Sammlung der Originalgemälde an.",
    eyebrow: "Abgehängt — 404",
    heading: "Diese Wand ist leer.",
    body: "Die gesuchte Seite ist nicht hier — vielleicht wurde sie verschoben. Zur Sammlung geht es hier entlang:",
    browse: "Zur Sammlung",
  },
  emailPages: {
    heading: "Benachrichtigungen über neue Gemälde",
    working: "Einen Moment…",
    back: "Zurück zur Galerie",
    confirmNeedsLink:
      "Diese Seite braucht ihren Link — tragen Sie sich über ein beliebiges „Benachrichtigen“-Feld ein und tippen Sie auf den Link in unserer E-Mail.",
    confirmed: "Sie sind eingetragen — für neue Gemälde und Veranstaltungen.",
    confirmFailed:
      "Dieser Link hat nicht funktioniert — vielleicht ist er älter als eine Woche. Tragen Sie sich über ein „Benachrichtigen“-Feld erneut ein.",
    goodbyeNeedsLink:
      "Diese Seite braucht ihren Link — er steht in jeder E-Mail zu einem neuen Gemälde.",
    goodbye: "Sie wurden ausgetragen — keine weiteren E-Mails.",
    goodbyeFailed:
      "Dieser Link hat nicht funktioniert. Versuchen Sie es mit dem Abmeldelink in der neuesten E-Mail.",
    retry:
      "Wir konnten die Änderung nicht bestätigen. Öffnen Sie den Link in Ihrer E-Mail in einer Minute erneut.",
    revisited:
      "Wenn Sie zu dieser Seite zurückkehren, bleiben Ihre E-Mail-Einstellungen unverändert.",
  },
  emails: {
    confirmSubject: "Bitte bestätigen Sie Ihre Atelier-Benachrichtigungen",
    confirm: (url: string) =>
      [
        "Jemand (hoffentlich Sie) möchte per E-Mail von neuen Bildern",
        "und Veranstaltungen aus dem Atelier von Barbara Straka erfahren.",
        "",
        "Hier bestätigen:",
        url,
        "",
        "Falls Sie das nicht waren, ignorieren Sie diese E-Mail — ohne den Klick",
        "wird niemand eingetragen.",
      ].join("\n"),
    alreadySubject: "Sie stehen bereits auf der Atelier-Liste",
    already: [
      "Jemand (hoffentlich Sie) möchte die E-Mails von Barbara Straka",
      "zu neuen Bildern erhalten, und diese Adresse steht bereits auf der Liste.",
      "Sie müssen nichts tun — neue Bilder und Veranstaltungen kommen weiterhin.",
      "",
      "Falls Sie das nicht waren, ignorieren Sie diese E-Mail.",
      "",
      "— Barbara",
    ].join("\n"),
    goodbyeSubject: "Von der Liste für neue Bilder entfernt",
    goodbye: [
      "Erledigt — Sie erhalten keine E-Mails mehr aus dem Atelier.",
      "Sie können sich jederzeit wieder auf der Website eintragen.",
      "",
      "— Barbara",
    ].join("\n"),
  },
};
