import type { Strings } from "./en";

export const nl: Strings = {
  location: "Calgary, Alberta",
  meta: {
    siteTitle: "Barbara Straka — Originele schilderijen",
    description:
      "Originele natuur- en abstracte schilderijen, rechtstreeks uit het atelier van de kunstenaar.",
  },
  layout: {
    retry: "Opnieuw proberen",
    loading: "Laden…",
    photoFailed: "Het schilderij kon niet worden geladen.",
    formFailed: "Het formulier is niet geladen. Er is niets verzonden.",
    copyBeforeReload: "Kopieer je tekst voordat je de pagina opnieuw laadt.",
    skip: "Naar de inhoud",
    home: "Home — terug naar de galerie",
    nav: "Hoofdmenu",
    collection: "Collectie",
    about: "Over",
    notifyMe: "Houd me op de hoogte",
    privacy: "Privacy",
    privacyNote: "Geen advertentietrackers",
    install: "Installeer de galerie-app",
    credits: "Credits",
    language: "Taal",
    readIn: "Lees deze site in het Nederlands",
    noThanks: "Nee, bedankt",
  },
  notify: {
    close: "Meldingen sluiten",
    title: "Mis geen enkel nieuw schilderij",
    body: "Ontvang een e-mail zodra er een nieuw schilderij in de galerie hangt of er een evenement aankomt. U meldt zich met één klik weer af, wanneer u maar wilt.",
    email: "E-mailadres",
    join: "Aanmelden",
    leave: "Afmelden",
  },
  notifyClient: {
    badEmail:
      "Dat e-mailadres lijkt niet te kloppen — controleer het en probeer het opnieuw.",
    joining: "Aanmelden…",
    checkInbox: "Kijk in uw inbox — met één tik is het bevestigd.",
    finishCheck:
      "Nog één stap — rond de korte controle hierboven af en probeer het dan opnieuw.",
    failed: "Dat lukte niet — probeer het straks opnieuw.",
    typeFirst: "Typ eerst het adres en tik dan op Afmelden.",
    leaving: "Afmelden…",
    left: "Klaar — dat adres staat niet meer op de lijst.",
    copied: "Gekopieerd.",
    copyFailed: "Kopiëren lukte niet — selecteer de tekst zelf.",
    tapToCopy: "Tik om dit bericht te kopiëren",
  },
  home: {
    tagline: "Originele natuur- en abstracte werken, met de hand geschilderd",
    headline: "Originele schilderijen, uit het atelier",
    lede: "Originele natuur- en abstracte werken, met de hand geschilderd en rechtstreeks vanuit het atelier verkocht.",
    browse: "Bekijk de collectie",
    getNotified: "Ontvang bericht over nieuw werk",
    points: [
      ["Originelen & prints", "één keer geschilderd, op bestelling gedrukt"],
      ["Direct", "uit het atelier, zonder galeriemarge"],
      ["Zorgvuldig verzonden", "samen geregeld na aankoop"],
    ],
    aboutEyebrow: "Uit het atelier",
    aboutTitle: (place: string) => `Geschilderd in ${place}`,
    about: [
      "Barbara Straka schildert natuur en abstractie in haar atelier in Calgary — prairielicht, stil water en kleurstudies die ergens tussen landschap en gevoel in zitten. Elk werk hier begint als origineel — de meeste zijn ook als print verkrijgbaar.",
      "Alles hier wordt rechtstreeks vanuit het atelier verkocht: de vermelde prijs is de volledige prijs, en de verzending regelen we samen na aankoop. Wilt u iets vragen over een werk? Open het en tik op <strong>Interesse?</strong> — uw bericht gaat rechtstreeks naar de kunstenaar.",
    ],
  },
  browse: {
    saved: "Favorieten",
    hint: "Tik op het hartje naast een schilderij om het hier op dit apparaat te bewaren.",
    heart: "Favoriet",
    previous: "Vorig schilderij",
    next: "Volgend schilderij",
    compare: "Vergelijk in deze kamer",
    view: "Bekijk schilderij",
    detail: "Detailfoto",
    error: "De foto kon niet worden geladen. Probeer het opnieuw.",
  },
  gallery: {
    newest: "Nieuwste schilderij",
    ask: "Vraag naar dit werk →",
    availableLabel: "Beschikbare schilderijen",
    eyebrow: "De collectie",
    title: "Beschikbare werken",
    count: (n: number) => `${n} ${n === 1 ? "werk" : "werken"}`,
    soldLabel: "Verkochte schilderijen",
    soldEyebrow: "Verzameld",
    soldTitle: "Hebben een thuis gevonden",
    soldCount: (n: number) => `${n} ${n === 1 ? "werk" : "werken"} verkocht`,
    new: "Nieuw",
    sold: "Verkocht",
  },
  painting: {
    back: "← Terug naar de collectie",
    fullscreen: (title: string) => `${title} schermvullend bekijken`,
    tapFullscreen: "Tik om schermvullend te bekijken",
    lightbox: "Schilderij schermvullend",
    closeFullscreen: "Schermvullende weergave sluiten",
    eyebrow: "Origineel schilderij · uniek",
    print: "Kunstdruk",
    soldNote: "Dit werk heeft een thuis gevonden.",
    priceOnRequest:
      "Prijs op aanvraag — stuur hieronder een berichtje om ernaar te vragen.",
    buyNow: (price: string) => `Nu kopen · ${price}`,
    payNote:
      "Kaart, Apple Pay of Google Pay. Liever Interac e-transfer, zonder kaartkosten? Vraag het hieronder en u krijgt de gegevens per e-mail.",
    interested: "Interesse?",
    inquiryNeedsJs:
      "Schakel JavaScript in uw browser in en laad deze pagina opnieuw om een bericht te sturen.",
    formTitle: "Vraag naar dit schilderij",
    shipNote: "De verzending regelt u na aankoop met de kunstenaar.",
    name: "Naam",
    email: "E-mail",
    message: "Bericht",
    messageLimit: "Kort je bericht in tot maximaal {limit} tekens.",
    messagePlaceholder: "Hallo, ik vind dit werk prachtig…",
    send: "Vraag versturen",
    roomShow: "Bekijk in een kamer",
    roomHide: "Toon het schilderij",
    roomAlt: (title: string) => `${title} boven een bank in een woonkamer`,
    roomTrue: "Ware grootte",
    wallTitle: "Probeer het aan uw muur",
    wallCamera: "Voorbeeld met camera",
    wallManual:
      "Gebruik de camera of een foto van uw muur. De galerie ontvangt uw beelden niet.",
    wallShare: "Voorbeeld delen",
    wallSave: "Voorbeeld opslaan",
    wallShareFailed:
      "Het voorbeeld kon niet worden geëxporteerd. Probeer het opnieuw.",
    wallPlace:
      "Versleep het schilderij en pas het formaat aan. De schaal is bij benadering.",
    wallSize: "Grootte van het schilderij",
    wallPhoto: "Foto kiezen",
    wallBlocked: "Camera niet beschikbaar. Kies een foto van uw muur.",
    wallInvalid: "Kan deze foto niet openen. Kies een andere.",
    wallQuickLook:
      "Verschijnt het schilderij op de vloer? Sleep het dan naar de muur.",
    wallTouch:
      "Ongeveer op ware grootte getoond. Tik op <strong>Bekijk aan uw muur</strong> en richt uw telefoon op de plek waar het zou hangen.",
    previewTitle: "3D-weergave",
    dragToRotate: "Sleep het schilderij om het te draaien.",
    loading3D: "3D-weergave laden…",
    failed3D: "De 3D-weergave kon niet worden geladen.",
    frontView: "Vooraanzicht",
    resetView: "Weergave herstellen",
    machineNote: "Titel en beschrijving automatisch vertaald uit het Engels.",
    wallScan:
      "Scan deze code met uw telefoon om het schilderij aan uw muur te bekijken.",
  },
  paintingClient: {
    sending: "Versturen…",
    sent: "Dank u — uw bericht is naar de kunstenaar verstuurd.",
    unsentChanges: "Uw wijzigingen zijn nog niet verzonden.",
    earlierSent:
      "Uw eerdere bericht is verzonden. Verstuur het opnieuw om uw wijzigingen door te geven.",
    queuedFailed:
      "Een opgeslagen bericht kon niet worden verzonden. Verstuur het opnieuw.",
    queuedExpired:
      "Een bericht is na 30 dagen verlopen zonder te zijn verzonden. Verstuur het opnieuw.",
    savedOffline:
      "Opgeslagen op dit apparaat. We proberen het automatisch opnieuw zodra je online bent.",
    checkUnavailable:
      "De spamcontrole is niet geladen. Controleer je verbinding of inhoudsblokker en probeer het opnieuw.",
    finishCheck:
      "Nog één stap — rond de korte controle hierboven af en tik dan opnieuw op Vraag versturen.",
    failed:
      "Dat is niet gelukt — controleer uw e-mailadres en probeer het opnieuw.",
    askQuestion: "Stel een vraag",
    openingCheckout: "Beveiligd afrekenen wordt geopend…",
    checkoutUnavailable:
      "Afrekenen is op dit moment niet mogelijk. Probeer het opnieuw.",
    viewOnWall: "Bekijk aan uw muur",
    arMove: "Beweeg uw telefoon langzaam",
    arStuck: "Richt even op de vloer",
    arAim: "Richt op de muur",
    arTap: "Tik om het hier op te hangen",
    arClose: "Sluiten",
    arHint: "Richt op een schakelaar of stopcontact aan de muur",
    arFailed: "De muurweergave ging niet open. Probeer het opnieuw.",
    arTryFallback: "Opnieuw met reserveweergave",
    share: "Deel dit schilderij",
    copyLink: "Kopieer de link naar dit schilderij",
    copied: "Gekopieerd.",
    shareFailed: "Delen lukte niet — probeer het opnieuw.",
    copyFailed:
      "Kopiëren lukte niet — houd de adresbalk ingedrukt om het te kopiëren.",
  },
  privacy: {
    title: "Privacy",
    description: "Hoe deze galerie met uw gegevens omgaat.",
    intro:
      "Barbara Straka beheert deze galerie in Calgary, Alberta. U kunt de galerie zonder account bezoeken. De galerie verkoopt geen persoonsgegevens en gebruikt geen advertentietrackers.",
    sections: [
      {
        heading: "Een bezoek aan de galerie",
        paragraphs: [
          "Cloudflare host de website. Cloudflare Web Analytics geeft zonder cookies statistieken over paginaweergaven, verwijzende websites, landen en soorten apparaten. Voor het inloggen op het privégedeelte van het atelier wordt een cookie gebruikt.",
          "Uw browser kan favorieten, taalkeuze, pagina’s en afbeeldingen op dit apparaat opslaan. De weergave aan de muur gebruikt met uw toestemming de camera en kan de viewer van Apple of Google openen. De galerie ontvangt geen camerabeelden.",
          "Cloudflare Turnstile controleert uw IP-adres en browsergegevens om spam via formulieren te weren. Om problemen op te lossen kan de site de pagina, de browser, het verzoeknummer en foutdetails vastleggen. Bij periodieke opschoning worden logboekvermeldingen ouder dan 90 dagen verwijderd.",
        ],
      },
      {
        heading: "Berichten en aankopen",
        paragraphs: [
          "Het formulier verzamelt uw naam, e-mailadres, bericht, de titel van het schilderij en de taal van de pagina. Resend mailt uw vraag naar Barbara zodat ze u kan antwoorden. Als het verzenden mislukt, kan uw browser het bericht bewaren en het opnieuw proberen. Als u sitegegevens wist, kunnen onverzonden berichten verloren gaan.",
          "De galerie bewaart een reservekopie in de database. Bij elke nieuwe vraag probeert de site kopieën van verzonden berichten ouder dan 24 uur en overige kopieën ouder dan 30 dagen te wissen. Kopieën kunnen langer bewaard blijven, ook in e-mail.",
          "Zet geen betaalkaartgegevens in berichten. Als online betalen beschikbaar is, verwerkt Stripe de betaling op een eigen pagina en geeft uw contact- en verzendgegevens aan Barbara door om de bestelling af te handelen.",
        ],
      },
      {
        heading: "Nieuws per e-mail",
        paragraphs: [
          "Als u zich aanmeldt of Barbara u uitnodigt, stuurt Resend u een bevestigingslink. Na bevestiging voegt de site uw adres toe aan de lijst bij Resend. Wilt u geen nieuws over schilderijen en evenementen meer ontvangen? Gebruik de afmeldlink in een nieuwsbrief of kies ‘Afmelden’ onder ‘Houd me op de hoogte’.",
        ],
      },
      {
        heading: "Waar uw gegevens worden verwerkt",
        paragraphs: [
          "Resend slaat e-mailgegevens op in de Verenigde Staten. Ook Cloudflare en Google, de aanbieder van Barbara’s Gmail-postvak, kunnen gegevens buiten Canada verwerken, onder meer in de Verenigde Staten.",
          "Neem contact op met Barbara als u vragen hebt over privacy, uw gegevens wilt inzien of laten corrigeren, of het beleid van de galerie voor diensten buiten Canada wilt opvragen.",
        ],
      },
    ],
    reply:
      "Hebt u een e-mail van de galerie ontvangen? U kunt Barbara bereiken door die te beantwoorden.",
    contact: "Naar het contactformulier bij een beschikbaar schilderij",
  },
  credits: {
    title: "Credits",
    description:
      "De opensourcesoftware en lettertypen waarmee deze galerie is gebouwd, en hun licenties.",
    intro:
      "Deze galerie is gebouwd met vrije opensourcesoftware en lettertypen. De makers vragen dat hun licenties met hun werk meereizen, dus hier zijn ze, met dank.",
    licenceNote:
      "De licentieteksten staan in het Engels, zoals hun auteurs ze schreven.",
    uses: {
      fraunces: "Het lettertype voor koppen en titels van schilderijen.",
      caveat:
        "Het handschrift in de handtekening en het briefje van het atelier.",
      three: "Bouwt het 3D-model achter “Bekijk aan uw muur”.",
      modelViewer: "Toont het schilderij aan uw muur in augmented reality.",
      lit: "Meegeleverd in <model-viewer>.",
      astro:
        "Bouwt de site en laat elk schilderij uitgroeien tot zijn eigen pagina.",
      zod: "Controleert de gegevens van het atelier bij binnenkomst.",
      qrcode: "Tekent de afdrukbare QR-kaartjes van het atelier.",
    },
  },
  thanks: {
    title: "Dank u",
    description: "Uw schilderij is onderweg.",
    eyebrow: "Betaling ontvangen",
    heading: "Dank u wel!",
    lede: "Het schilderij is van u. Stripe heeft uw bon gemaild, en Barbara Straka neemt per e-mail contact met u op over de verzending.",
    back: "Terug naar de galerie",
  },
  notFound: {
    title: "Niet gevonden",
    description:
      "Deze pagina bestaat niet. Bekijk in plaats daarvan de collectie originele schilderijen.",
    eyebrow: "Van de muur — 404",
    heading: "Die muur is leeg.",
    body: "De pagina die u zoekt is er niet — misschien is ze verplaatst. De collectie is deze kant op:",
    browse: "Bekijk de collectie",
  },
  emailPages: {
    heading: "Meldingen van nieuwe schilderijen",
    working: "Bezig…",
    back: "Terug naar de galerie",
    confirmNeedsLink:
      "Deze pagina werkt alleen via de link — meld u aan via een vak Houd me op de hoogte en tik op de e-mail die we sturen.",
    confirmed: "U staat op de lijst — nieuwe schilderijen en evenementen.",
    confirmFailed:
      "Die link werkte niet — misschien is hij ouder dan een week. Meld u opnieuw aan via een vak Houd me op de hoogte.",
    goodbyeNeedsLink:
      "Deze pagina werkt alleen via de link — die staat in elke e-mail over een nieuw schilderij.",
    goodbye: "U bent afgemeld — geen e-mails meer.",
    goodbyeFailed:
      "Deze link werkte niet. Probeer de afmeldlink in de laatste e-mail die u hebt ontvangen.",
    retry:
      "We konden de wijziging niet bevestigen. Open de link in uw e-mail over een minuut opnieuw.",
    revisited:
      "Als u terugkeert naar deze pagina, veranderen uw e-mailvoorkeuren niet.",
  },
  emails: {
    confirmSubject: "Bevestig uw berichten van het atelier",
    confirm: (url: string) =>
      [
        "Iemand (hopelijk u) heeft gevraagd om per e-mail te horen over nieuwe schilderijen",
        "en evenementen uit het atelier van Barbara Straka.",
        "",
        "Bevestig hier:",
        url,
        "",
        "Was u dit niet? Negeer dan dit bericht — zonder die klik",
        "komt niemand op de lijst.",
      ].join("\n"),
    alreadySubject: "U staat al op de lijst van het atelier",
    already: [
      "Iemand (hopelijk u) heeft gevraagd om de e-mails over nieuwe schilderijen",
      "van Barbara Straka te ontvangen, en dit adres staat al op de lijst.",
      "U hoeft niets te doen — nieuwe schilderijen en evenementen blijven komen.",
      "",
      "Was u dit niet? Negeer dan dit bericht.",
      "",
      "— Barbara",
    ].join("\n"),
    goodbyeSubject: "Verwijderd van de lijst voor nieuwe schilderijen",
    goodbye: [
      "Gedaan — u ontvangt geen e-mails meer van het atelier.",
      "U kunt zich altijd opnieuw aanmelden via de website.",
      "",
      "— Barbara",
    ].join("\n"),
  },
};
