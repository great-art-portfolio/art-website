import type { Strings } from "./en";

export const it: Strings = {
  location: "Calgary, Alberta",
  meta: {
    siteTitle: "Barbara Straka — Dipinti originali",
    description:
      "Dipinti originali di natura e astratti, direttamente dallo studio dell’artista.",
  },
  layout: {
    retry: "Riprova",
    loading: "Caricamento…",
    photoFailed: "Impossibile caricare il dipinto.",
    formFailed: "Il modulo non è stato caricato. Non è stato inviato nulla.",
    copyBeforeReload: "Copia il testo prima di ricaricare la pagina.",
    skip: "Vai al contenuto",
    home: "Home — torna alla galleria",
    nav: "Principale",
    collection: "Collezione",
    about: "L’artista",
    notifyMe: "Avvisami",
    privacy: "Privacy",
    privacyNote: "Nessun tracciamento pubblicitario",
    install: "Installa l’app della galleria",
    credits: "Crediti",
    language: "Lingua",
    readIn: "Leggi questo sito in italiano",
    noThanks: "No, grazie",
  },
  notify: {
    close: "Chiudi gli avvisi",
    title: "Non perderti nessun nuovo dipinto",
    body: "Ricevi un’email quando un nuovo dipinto arriva in galleria o c’è un evento in programma. Puoi cancellarti quando vuoi, con un clic.",
    email: "Indirizzo email",
    join: "Iscriviti alla lista",
    leave: "Esci dalla lista",
  },
  notifyClient: {
    badEmail: "Questa email non sembra corretta — controllala e riprova.",
    joining: "Iscrizione in corso…",
    checkInbox: "Controlla la posta — basta un tocco per confermare.",
    finishCheck:
      "Ancora un passo — completa il breve controllo qui sopra, poi riprova.",
    failed: "Non ha funzionato — riprova tra poco.",
    typeFirst: "Scrivi prima l’indirizzo, poi tocca Esci dalla lista.",
    leaving: "Uscita in corso…",
    left: "Fatto — quell’indirizzo non è più nella lista.",
    copied: "Copiato.",
    copyFailed: "Impossibile copiare — seleziona il testo.",
    tapToCopy: "Tocca per copiare questo messaggio",
  },
  home: {
    tagline: "Originali di natura e astratti, dipinti a mano",
    headline: "Dipinti originali, dallo studio",
    lede: "Originali di natura e astratti, dipinti a mano e venduti direttamente dallo studio.",
    browse: "Sfoglia la collezione",
    getNotified: "Ricevi un avviso per le nuove opere",
    points: [
      ["Originali e stampe", "dipinti una volta, stampati su richiesta"],
      ["Direttamente", "dallo studio, senza ricarichi di galleria"],
      ["Spedizione con cura", "organizzata insieme dopo l’acquisto"],
    ],
    aboutEyebrow: "Dallo studio",
    aboutTitle: (place: string) => `Dipinti a ${place}`,
    about: [
      "Barbara Straka dipinge la natura e l’astrazione nel suo studio di Calgary — la luce della prateria, acque tranquille e studi di colore a metà strada tra paesaggio ed emozione. Ogni opera qui nasce come originale, e la maggior parte è disponibile anche in stampa.",
      "Qui tutto si vende direttamente dallo studio: il prezzo indicato è il prezzo pieno, e la spedizione si organizza insieme dopo l’acquisto. Per chiedere di un’opera, aprila e tocca <strong>Ti interessa?</strong> — il tuo messaggio arriva direttamente all’artista.",
    ],
  },
  browse: {
    saved: "Preferiti",
    hint: "Tocca il cuore accanto a un’opera per salvarla qui su questo dispositivo.",
    heart: "Preferito",
    previous: "Opera precedente",
    next: "Opera successiva",
    compare: "Confronta in questa stanza",
    view: "Vedi opera",
    detail: "Foto di dettaglio",
    error: "Impossibile caricare la foto. Riprova.",
  },
  gallery: {
    newest: "Il dipinto più recente",
    ask: "Chiedi di quest’opera →",
    availableLabel: "Dipinti disponibili",
    eyebrow: "La collezione",
    title: "Opere disponibili",
    count: (n: number) => `${n} ${n === 1 ? "opera" : "opere"}`,
    soldLabel: "Dipinti venduti",
    soldEyebrow: "Collezionati",
    soldTitle: "Hanno trovato casa",
    soldCount: (n: number) =>
      `${n} ${n === 1 ? "opera venduta" : "opere vendute"}`,
    new: "Nuovo",
    sold: "Venduto",
  },
  painting: {
    back: "← Torna alla collezione",
    fullscreen: (title: string) => `Guarda ${title} a schermo intero`,
    tapFullscreen: "Tocca per vedere a schermo intero",
    lightbox: "Dipinto a schermo intero",
    closeFullscreen: "Chiudi schermo intero",
    eyebrow: "Dipinto originale · pezzo unico",
    print: "Stampa",
    soldNote: "Quest’opera ha trovato casa.",
    priceOnRequest: "Prezzo su richiesta — scrivi qui sotto per chiederlo.",
    buyNow: (price: string) => `Acquista ora · ${price}`,
    payNote:
      "Carta, Apple Pay o Google Pay. Preferisci Interac e-transfer, senza commissioni sulla carta? Chiedi qui sotto e riceverai i dettagli via email.",
    interested: "Ti interessa?",
    inquiryNeedsJs:
      "Per inviare un messaggio, attiva JavaScript nel browser e ricarica questa pagina.",
    formTitle: "Chiedi di questo dipinto",
    shipNote: "Spedizione da concordare con l’artista dopo l’acquisto.",
    name: "Nome",
    email: "Email",
    message: "Messaggio",
    messageLimit: "Riduci il messaggio a un massimo di {limit} caratteri.",
    messagePlaceholder: "Ciao, adoro quest’opera…",
    send: "Invia la richiesta",
    roomShow: "Vedilo in una stanza",
    roomHide: "Mostra il dipinto",
    roomAlt: (title: string) => `${title} sopra un divano in soggiorno`,
    roomTrue: "Dimensioni reali",
    wallTitle: "Provalo sulla tua parete",
    wallCamera: "Anteprima con fotocamera",
    wallManual:
      "Usa la fotocamera o una foto della parete. La galleria non riceve le tue immagini.",
    wallShare: "Condividi anteprima",
    wallSave: "Salva anteprima",
    wallShareFailed: "Impossibile esportare l’anteprima. Riprova.",
    wallPlace:
      "Trascina il quadro e regola le dimensioni. La scala è approssimativa.",
    wallSize: "Dimensioni del quadro",
    wallPhoto: "Scegli una foto",
    wallBlocked: "Fotocamera non disponibile. Scegli una foto della parete.",
    wallInvalid: "Impossibile aprire questa foto. Scegline un’altra.",
    wallQuickLook:
      "Se il quadro appare sul pavimento, trascinalo sulla parete.",
    wallTouch:
      "Mostrato in dimensioni quasi reali. Tocca <strong>Guardalo sulla tua parete</strong>, poi punta il telefono dove lo appenderesti.",
    previewTitle: "Anteprima 3D",
    dragToRotate: "Trascina il quadro per ruotarlo.",
    loading3D: "Caricamento dell’anteprima 3D…",
    failed3D: "Impossibile caricare l’anteprima 3D.",
    frontView: "Vista frontale",
    resetView: "Ripristina vista",
    machineNote: "Titolo e descrizione tradotti automaticamente dall’inglese.",
    wallScan:
      "Inquadra questo codice con il telefono per vedere come starebbe il quadro sulla tua parete.",
  },
  paintingClient: {
    sending: "Invio in corso…",
    sent: "Grazie — il tuo messaggio è stato inviato all’artista.",
    unsentChanges: "Le modifiche non sono state inviate.",
    earlierSent:
      "Il messaggio precedente è stato inviato. Invialo di nuovo per condividere le modifiche.",
    queuedFailed:
      "Non è stato possibile inviare un messaggio salvato. Invialo di nuovo.",
    queuedExpired:
      "Un messaggio è scaduto dopo 30 giorni senza essere stato inviato. Invialo di nuovo.",
    savedOffline:
      "Messaggio salvato su questo dispositivo. Riproveremo automaticamente quando sarai online.",
    checkUnavailable:
      "Il controllo antispam non si è caricato. Controlla la connessione o il blocco dei contenuti e riprova.",
    finishCheck:
      "Ancora un passo — completa il breve controllo qui sopra, poi tocca di nuovo Invia la richiesta.",
    failed:
      "Non è andato a buon fine — controlla il tuo indirizzo email e riprova.",
    askQuestion: "Fai una domanda",
    openingCheckout: "Apertura del pagamento sicuro…",
    checkoutUnavailable: "Il pagamento non è disponibile al momento. Riprova.",
    viewOnWall: "Guardalo sulla tua parete",
    arMove: "Muovi lentamente il telefono",
    arStuck: "Inquadra il pavimento per un attimo",
    arAim: "Inquadra la parete",
    arTap: "Tocca per appenderlo qui",
    arClose: "Chiudi",
    arHint: "Inquadra un interruttore o una presa sulla parete",
    arFailed: "La vista sulla parete non si è aperta. Riprova.",
    arTryFallback: "Riprova con l'alternativa",
    share: "Condividi questo dipinto",
    copyLink: "Copia il link a questo dipinto",
    copied: "Copiato.",
    shareFailed: "Impossibile condividere — riprova.",
    copyFailed:
      "Impossibile copiare — tieni premuta la barra degli indirizzi per copiarlo.",
  },
  privacy: {
    title: "Privacy",
    description: "Come questa galleria tratta i tuoi dati.",
    intro:
      "Barbara Straka gestisce questa galleria a Calgary, in Alberta. Puoi visitarla senza creare un account. La galleria non vende dati personali e non usa strumenti di tracciamento pubblicitario.",
    sections: [
      {
        heading: "Visita alla galleria",
        paragraphs: [
          "Cloudflare ospita il sito. Cloudflare Web Analytics fornisce statistiche su pagine viste, siti di provenienza, paesi e tipi di dispositivo senza usare cookie. L’accesso allo studio privato richiede un cookie.",
          "Il browser può salvare preferiti, lingua, pagine e immagini su questo dispositivo. L’anteprima sulla parete usa la fotocamera con il tuo permesso e può aprire il visualizzatore di Apple o Google. La galleria non riceve immagini dalla fotocamera.",
          "Cloudflare Turnstile controlla il tuo indirizzo IP e i dati del browser per filtrare lo spam nei moduli. Per risolvere i problemi, il sito può registrare pagina, browser, identificativo della richiesta e dettagli dell’errore. La pulizia periodica elimina le registrazioni più vecchie di 90 giorni.",
        ],
      },
      {
        heading: "Messaggi e acquisti",
        paragraphs: [
          "Il modulo raccoglie il tuo nome, l’indirizzo email, il messaggio, il titolo del dipinto e la lingua della pagina. Resend inoltra la richiesta a Barbara via email per permetterle di risponderti. Se l’invio fallisce, il browser può salvare il messaggio e riprovare. Cancellando i dati del sito potresti perdere i messaggi in attesa.",
          "La galleria conserva una copia di sicurezza nel database. A ogni nuova richiesta, il sito tenta di eliminare le copie dei messaggi inviati da più di 24 ore e quelle degli altri messaggi dopo 30 giorni. Le copie possono rimanere più a lungo, anche nella posta elettronica.",
          "Non inserire i dati della carta nei messaggi. Se è disponibile il pagamento online, Stripe lo gestisce sulla propria pagina e comunica a Barbara i dati di contatto e di spedizione per evadere l’ordine.",
        ],
      },
      {
        heading: "Novità via email",
        paragraphs: [
          "Quando ti iscrivi o Barbara ti invita, Resend ti invia un link di conferma. Dopo la conferma, il sito aggiunge il tuo indirizzo alla lista su Resend. Per non ricevere più novità su dipinti ed eventi, usa il link di cancellazione in una newsletter o scegli “Esci dalla lista” in “Avvisami”.",
        ],
      },
      {
        heading: "Dove vengono trattati i dati",
        paragraphs: [
          "Resend conserva i dati delle email negli Stati Uniti. Anche Cloudflare e Google, che fornisce la casella Gmail di Barbara, possono trattare dati fuori dal Canada, anche negli Stati Uniti.",
          "Contatta Barbara per domande sulla privacy, per chiedere l’accesso ai tuoi dati o la loro rettifica o per richiedere le politiche della galleria sui servizi utilizzati fuori dal Canada.",
        ],
      },
    ],
    reply:
      "Se hai ricevuto un’email dalla galleria, puoi rispondere per contattare Barbara.",
    contact: "Usa il modulo di un dipinto disponibile",
  },
  credits: {
    title: "Crediti",
    description:
      "Il software open source e i caratteri con cui è costruita questa galleria, e le loro licenze.",
    intro:
      "Questa galleria è costruita con software e caratteri liberi e open source. I loro autori chiedono che le licenze li accompagnino, quindi eccole qui, con gratitudine.",
    licenceNote:
      "I testi delle licenze sono in inglese, come li hanno scritti i loro autori.",
    uses: {
      fraunces: "Il carattere dei titoli e dei nomi dei dipinti.",
      caveat: "La scrittura a mano della firma e del biglietto dello studio.",
      three: "Costruisce il modello 3D dietro «Guardalo sulla tua parete».",
      modelViewer: "Mostra il dipinto sulla tua parete in realtà aumentata.",
      lit: "Incluso dentro <model-viewer>.",
      astro:
        "Costruisce il sito e fa sì che ogni dipinto si allarghi fino a diventare la sua pagina.",
      zod: "Controlla i dati dello studio al loro arrivo.",
      qrcode: "Disegna i biglietti QR stampabili dello studio.",
    },
  },
  thanks: {
    title: "Grazie",
    description: "Il tuo dipinto è in arrivo.",
    eyebrow: "Pagamento ricevuto",
    heading: "Grazie!",
    lede: "Il dipinto è tuo. Stripe ti ha inviato la ricevuta via email, e Barbara Straka ti scriverà per organizzare la spedizione.",
    back: "Torna alla galleria",
  },
  notFound: {
    title: "Pagina non trovata",
    description:
      "Questa pagina non esiste. Sfoglia invece la collezione di dipinti originali.",
    eyebrow: "Parete vuota — 404",
    heading: "Questa parete è vuota.",
    body: "La pagina che cerchi non è qui — forse è stata spostata. La collezione è da questa parte:",
    browse: "Sfoglia la collezione",
  },
  emailPages: {
    heading: "Avvisi per i nuovi dipinti",
    working: "Un momento…",
    back: "Torna alla galleria",
    confirmNeedsLink:
      "Questa pagina ha bisogno del suo link — iscriviti da un qualsiasi riquadro Avvisami e tocca l’email che ti mandiamo.",
    confirmed: "Sei nella lista — nuovi dipinti ed eventi.",
    confirmFailed:
      "Quel link non ha funzionato — forse ha più di una settimana. Iscriviti di nuovo da un qualsiasi riquadro Avvisami.",
    goodbyeNeedsLink:
      "Questa pagina ha bisogno del suo link — lo trovi in ogni email sui nuovi dipinti.",
    goodbye: "Indirizzo rimosso — niente più email.",
    goodbyeFailed:
      "Il link non ha funzionato. Prova il link per annullare l’iscrizione nell’ultima email ricevuta.",
    retry:
      "Non abbiamo potuto confermare la modifica. Tra un minuto riapri il link nell’email.",
    revisited: "Tornare su questa pagina non modifica le tue preferenze email.",
  },
  emails: {
    confirmSubject: "Conferma gli avvisi dello studio",
    confirm: (url: string) =>
      [
        "Qualcuno (speriamo tu) ha chiesto di ricevere via email",
        "i nuovi dipinti e gli eventi dello studio di Barbara Straka.",
        "",
        "Conferma qui:",
        url,
        "",
        "Se non sei stato tu, ignora questo messaggio: nessuno entra nella lista",
        "senza quel clic.",
      ].join("\n"),
    alreadySubject: "Sei già nella lista dello studio",
    already: [
      "Qualcuno (speriamo tu) ha chiesto di ricevere le email sui nuovi dipinti",
      "di Barbara Straka, e questo indirizzo è già nella lista.",
      "Non devi fare nulla: nuovi dipinti ed eventi continueranno ad arrivare.",
      "",
      "Se non sei stato tu, ignora questo messaggio.",
      "",
      "— Barbara",
    ].join("\n"),
    goodbyeSubject: "Rimosso dalla lista dei nuovi dipinti",
    goodbye: [
      "Fatto: non riceverai più email dallo studio.",
      "Puoi iscriverti di nuovo quando vuoi dal sito.",
      "",
      "— Barbara",
    ].join("\n"),
  },
};
