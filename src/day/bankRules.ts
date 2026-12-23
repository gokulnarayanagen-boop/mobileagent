/**
 * How to read a bank's SMS. The rules come from the Spencheck app
 * (sms_expense_detector.dart, sms_payment_details.dart), where they were
 * checked against messages from 35 banks: a change here belongs there too.
 * bankSms.ts says in which order they are used.
 */

// Is it a payment at all?
/** Money went out: the words banks use for it. */
export const debit = /\b(debited|spent|paid|purchase|withdrawn|sent|deducted|charged|transferred|used for|done via|transfer of|debit(?=\s+(?:inr|rs\.?|₹)\s*\d)|thanks for paying|thank you for using(?=.{0,75}\bcard\b.{0,65}\bfor\s+(?:inr|rs\.?|₹))|txn on(?=.{0,45}\b(?:card|cc)\b)|(?<!make a )(?:transaction|txn) (?:alert|of)|(?<!auto[\s-])debit of|debit alert|withdrawal of|payment of|charge of)\b/i;
/** The same in Hindi and Telugu. */
export const debitRegional = /(?:डेबिट (?:किया गया|हुआ|हुए)|राशि काटी गई|డెబిట్ (?:చేయబడింది|అయింది|అయ్యింది))/i;
export const notDebitRegional = /(?:डेबिट\s+(?:नहीं|होगा|होगी)|नहीं\s+(?:कटी|काटा)|(?:भुगतान|लेनदेन)\s+(?:विफल|असफल|अनुरोध)|राशि\s+वापस|డెబిట్\s+కాలేదు|(?:చెల్లింపు|లావాదేవీ)\s+విఫల|చెల్లింపు\s+అభ్యర్థన|(?:ओटीपी|ఓటీపీ)\D{0,12}[0-9]{4,8})/i;
/** A payment is named, but it did not happen, is still to come, came back, or is only an offer. Wins over `debit`. */
export const notDone = /\b(requested|will be (?:auto[\s-]?)?debited|has requested|payment request|is due(?:\s+(?:on|by)|(?=[.!?]|$))|pay (?:the )?minimum amount|(?<!\ba\s)(?<!\bany\s)failed|(?<!\ba\s)(?<!\bany\s)declined|reversed|refunded|credited to your|(?:received|credited)\s+(?:towards|against|for)\s+(?:your\s+)?(?:[\w.-]+\s+){0,4}(?:credit\s+)?card\b|received your (?:[\w.-]+\s+){0,3}?payment|converted (to|into) emi|^(?:[^.!?\d]{0,40}[,:]\s*)?convert\b.{0,80}?\b(?:to|into)\s+(?:\w+\s+){0,2}emi|(?:every|each) (?:purchase|transaction|txn|spend|payment)s?|any (?:purchase|transaction|txn|spend|payment)s? (?:of|above|over|worth|more than)|on your first \w+ transaction)\b/i;
/** Still pending, on hold, or the cash never came out. */
export const unfinished = /\b(?:(?:txn|transaction|payment|transfer)(?:\s+status)?\s*[:=-]?\s*(?:(?:is|was|remains)\s+)?(?:pending|processing|on hold)|pending (?:payment |merchant )?confirmation|pre[ -]?authori[sz](?:ation|ed)|(?:amount|funds) (?:is |are |temporarily )?(?:blocked|on hold|earmarked)|(?:lien|hold) (?:placed|marked)|beneficiary (?:was |is )?not credited|cash not dispensed)\b/i;
/** "If your payment is reversed, …" at the end of a real one: taken out before looking for `notDone`. */
export const ifReversed = /\bif (?:your |the |this )?(?:payment|transaction|amount) (?:is|was|gets|remains) (?:pending|reversed|refunded|declined)\b/i;
/** Not about a payment: balances, statements, loans, rewards. Real ones often end with such a line, so this only counts when no payment was found. */
export const notAbout = /\b(credited with|credited to (a\/c|account)|mini statement|balance is low|\bbalance\b.{0,40}\bis\s+rs|when you spend|voucher worth|spends? of (?:rs|inr)|eligible for|limit increase|refer a friend|balance transfer|starting at (?:rs|inr)|at just (?:rs|inr)|minimum of (?:rs|inr)|cover of (?:rs|inr)|cashback up to|transactions? above|earn \d+x|\d+x (?:points|rewards)|add[\s-]?on card|free of cost|p\.a\.|surcharge waiver|lounge access|\d{1,3}% off|reward points|bonus|has been inactive|make a transaction|set up auto|earn \d+ points|convert\b.{0,80}?\b(to|into) emi|worth rs\.?\s?\d+|visit (the|your) nearest|earn up to rs\.?\s?\d+|still earning|download (the|our)|will be processed|mandate registered|statement.{0,30}(is )?ready|card has been activated|activated successfully|(interest )?rate.{0,60}(has been )?revised|(account|card).{0,20}(has been |is )?(temporarily )?blocked|has bounced|bounced due to|positive pay|(pin|password).{0,20}changed successfully|payment reminder|this is a reminder)\b/i;
/** An OTP with its code. "Never share your OTP" under a real payment has no code. */
export const otpCode = /\b(?:otp|one time password)\s+(?:for (?:txn|transaction|purchase|payment)|to (?:authorize|authorise|approve))\b|\b(?:otp|one time password)\b[^.!?]{0,60}?\b\d{4,8}\b|\b\d{4,8}\b[^.!?]{0,30}?\b(?:otp|one time password)\b/is;
/** A person writing "Hi, I paid …". */
export const chat = /^\s*(?:hey|hi|hello)[,! ]+i\s+(?:paid|sent|transferred)\b/i;
/** What comes before the payment word already says it is an offer, or still to come. */
export const offerLead = /\b(?:pre[\s-]?approved|eligible for|instant loan|loan offer|credit card offer|apply (?:for|now)|get up to|will be(?:\s+auto[\s-]?)?$|scheduled to be$)\b/i;
/** "You spent Rs.12,000 at Amazon this month." */
export const recap = /^\s*(?:you|your card)\s+(?:have\s+|has\s+)?(?:paid|spent)\b.{0,140}\b(?:last week|last month|this month|this cycle|this quarter)\b/i;
/** Something was done with money, in words no bank rule knows: worth asking about. */
export const moved = /\b(?:balance adjusted|adjusted your balance|processed|completed|successful|activity noted (?:at|towards))\b/i;

// Adverts
export const promoLink = /\b(?:https?:\/\/)?[a-z0-9-]{2,12}\.(?:ly|io|in|co|me|link|gl|cc)\/\S+/i;
export const promoCall = /\b(?:upgrade|apply (?:for|now)|join now|get up to|click here|click the link|tap here|visit (?:the |your )?nearest|grab|hurry|book now|buy now|shop now|order now|claim (?:your|now)|avail (?:this|now|the)|don'?t miss|limited (?:period|time)|call now|know more|explore now|activate now|subscribe now|redeem now|start now|request now|accept now|to opt.?out|to unsubscribe|reply stop)\b/i;
export const promoOffer = /\b(?:\d{1,3}%\s*(?:off|cashback|discount|interest)|flat\s*(?:rs\.?\s*)?\d+\s*off|offer(?:s)?\s*(?:valid|ends|inside)|exclusive offer|special offer|free\s+(?:gift|trial|delivery|voucher)|congratulations|congrats|pre-?approved|instant loan|lowest (?:rate|emi)|no cost emi|reward points? worth|t&c apply)\b/i;
/** "… on your next purchase": a spend that has not happened, … */
export const nextSpend = /\b(?:(?:next|first|every|each|any|qualifying|eligible|minimum)\s+(?:(?:upi|card|online|credit|debit)\s+){0,2}(?:purchase|payment|transaction|txn|spend|swipe)s?|(?:when(?:ever)?|if)\s+you\s+(?:make|complete|pay|spend|shop|swipe|purchase|transact)|(?:make|complete)\s+(?:a|an|your)\s+(?:(?:upi|card|online)\s+)?(?:purchase|payment|transaction|txn|swipe))\b/i;
/** … with a reward for it. Such a line is cut out of the message. */
export const reward = /\b(?:cash[\s-]?back|rewards?|bonus|points?|vouchers?|discounts?|off|save(?=\s+(?:₹|rs\.?|inr|\d)))\b/i;
export const rewardVerb = /\b(?:get|earn|save|redeem|enjoy|claim|unlock|win|avail|(?:when(?:ever)?|if)\s+you)\b/i;
export const state = /\b(?:debited|spent|withdrawn|sent|deducted|charged|transferred|(?<!\bbe )(?:paid|credited|received)|completed|declined|failed|pending|refunded|reversed|blocked|otp)\b/i;
/** Where one line ends. "Rs.", "INR." and "No." do not end it. */
export const clauseEnd = /[!?\r\n;।]+|(?<!\brs)(?<!\binr)(?<!\bno)(?<!\bref)\.(?=\s|$)|$/i;

// How much?
export const amount = /(?:(?<![a-z])(?:रुपये|रु\.?|రూ\.?|rs\.?|inr|usd|eur|gbp|aed|cad|aud|sgd|jpy|chf|nzd|hkd|sar|qar|omr|bhd|kwd|lkr|npr|bdt|myr|thb|cny|krw|sek|nok|dkk|zar|brl|idr|mxn|try|php)|[₹$£€])[\s:]*(\d[\d,]*(?:\.\d{1,2})?)|(?<![\w.*])(\d[\d,]*(?:\.\d{1,2})?)\s*(?:(?:रुपये|रु\.?|రూ\.?|rs\.?|inr|usd|eur|gbp|aed|cad|aud|sgd|jpy|chf|nzd|hkd|sar|qar|omr|bhd|kwd|lkr|npr|bdt|myr|thb|cny|krw|sek|nok|dkk|zar|brl|idr|mxn|try|php)\b|[₹$£€](?![\s:]*\d))/i;
/** "debited by 40.00", with no Rs. anywhere. */
export const amountAfterDebit = /\b(?:debited|spent|paid|withdrawn|sent|deducted|charged|transferred)\s+(?:by|with|for|of)?\s*(?:rs\.?|inr|₹|\$|£|€)?[\s:]*(\d[\d,]*(?:\.\d{1,2})?)\b/i;
export const bareAmount = /\b\d[\d,]*\.\d{2}\b/;
/** What is left in the account is not what was spent. */
export const balance = /(?:avl\s*(?:limit|lmt)|available\s*(?:bal(?:ance)?|limit|lmt)|bal(?:ance)?|limit|lmt)\s*[:\-]?\s*(?:is\s+)?(?:रुपये|रु\.?|రూ\.?|rs\.?|inr|usd|eur|gbp|aed|cad|aud|sgd|jpy|chf|nzd|hkd|sar|qar|omr|bhd|kwd|lkr|npr|bdt|myr|thb|cny|krw|sek|nok|dkk|zar|brl|idr|mxn|try|php|[₹$£€])?[\s:]*\d[\d,]*(?:\.\d{1,2})?/i;
export const foreign = /(?:usd|eur|gbp|aed|cad|aud|sgd|jpy|chf|nzd|hkd|sar|qar|omr|bhd|kwd|lkr|npr|bdt|myr|thb|cny|krw|sek|nok|dkk|zar|brl|idr|mxn|try|php)|[£€$]/i;
/** "Not you? Call 1800…" */
export const support = /\bnot\s+(?:you|u)\s*\?\s*(?:(?:please|try|call(?:ing)?|dial(?:ling)?|contact|us|on|at)\s+)+\+?\d(?:[ \t()-]*\d){3,}/i;
export const maskedDigits = /(?:[x*•]+|\.{2,}|\bending(?:\s+(?:in|with))?)\s*[#*•]?\s*\d{2,}\b/i;
export const referenceDigits = /\b(?:rrn|ref(?:erence)?(?:\.?\s*no\.?)?|txn\s*id)\s*[:#-]?\s*[a-z]?\d{6,}\b/i;

// From which account, and how?
export const last4 = /(?:card|a\/c|account)?\s*(?:x+|\*+|\.{2,}|ending)\s*[#*•]?\s*(\d{4})\b/i;
export const masked = /(?:x+|\*+|\.{2,}|ending(?:\s+(?:in|with))?)\s*[#*•]?\s*(\d{4})\b/i;
/** One UPI payment, by its number. */
export const upiReference = /\bUPI\b[\s:/-]*(?:ref(?:erence)?(?:\s*no\.?)?|rrn|txn(?:\s*id)?|transaction(?:\s*id)?|id|no\.?|number)?[\s:/-]*\d{6,}\b/i;
export const upiWords = /\b(?:using|via|through|thru|by|towards)\s+upi\b|\bfor\s+upi\s+(?:trf|transfer|to)\b|\bupi\s+(?:payment|trf|transfer|transaction|user)\b|\bupi\/p2[mp]\/|\bto\s+(?:vpa\s+|[\w.-]+@[\w.-]+)/i;
export const upiBefore = /\b(?:through|thru|using|by)\s+(?=upi\b)/i;
export const upiApp = /\b(?:via|through|using|paid with|from your)\s+(?:the\s+)?(google\s*pay|gpay|phonepe|paytm|amazon\s*pay|bhim|cred|mobikwik|freecharge)\b/i;
export const reference = /\b(?:upi(?:\/p2[mp]\/|\s*[:/-]\s*)|rrn\s*[:#-]?\s*|(?:ref(?:erence)?(?:\.?\s*no\.?)?|(?:upi\s+)?txn\s*id|utr)\s*[:#-]?\s*)((?:[a-z]?\d{9,20}|[a-z]{2,5}\d[a-z\d]{6,24}))\b/i;
/** Cash taken out, card bills, loans, own accounts, plain transfers: only the user knows what for. */
export const notShopping = /\b(?:withdraw(?:al|n)|cash wdl|(?:own|self|internal)[ -]transfer|to (?:your|own|self) (?:a\/?c|account|wallet)|wallet (?:load|top[ -]?up)|(?:credit card|cc|card) (?:bill|dues|repayment)|cash withdraw(?:al|n)|transferred to (?:own|self)|(?:rent|security) deposit refund|(?:bill payment|payment) (?:towards|for|to) (?:your )?(?:credit card|card a\/c)|loan (?:repayment|emi)|emi (?:payment|repayment)|mutual fund|sip (?:investment|debit|instalment)|upi\/p2p\/|neft|imps|rtgs)\b/i;

// To whom?
export const phoneNumber = /^\d{5,}$/;
export const notShop = /^(?:block|report|dispute|unsubscribe)(?:\s|$)|^upi$|^your\b|^emi$|^(?:rs\.?|inr|usd|eur|gbp|₹|\$|£|€)\s*\d/i;
export const link = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]{2,}\.(?:com|in|io|ly|co|net|org|link|me|app|gl|cc|info|biz)\/\S*/i;
export const shopTail = /\s+of\s+(?:rs\.?|inr|usd|eur|gbp|₹|\$|£|€)\b.*$|\s+ref(?:erence)?\.?\s*(?:no\.?)?\s*:?\s*\d.*$|\s+(?:noted|dated|credited|debited)\s*$/i;
export const shopLead = /^(?:beneficiary|benificiary|payee|vpa|to)\s+/i;
/** "RAZORPAY*ZOMATO": the shop is what follows. */
export const gatewayAndShop = /^(?:razorpay|billdesk|payu|cashfree|ccavenue|instamojo|paytmpg|phonepe\s*paymnt|paypal)[\s*:\-]+(.+)$/i;
export const gatewayOnly = /^(?:razorpay|billdesk|payu|cashfree|ccavenue|instamojo|paytmpg|phonepe\s*paymnt|paypal)[a-z0-9]*$/i;

// Who sent it?
export const bankName = /(icici|hdfc|\bsbi|axis|kotak|yesbank|indusind|idfc|\bpnb|\bbob|canara|union\s*bank|federal|\brbl|hsbc|citi|paytm|phonepe|gpay|googlepay|\bupi\b|bhim|\bybl\b|amazonpay|freecharge|mobikwik)/i;
/** India's registered senders: "AD-ICICIB", "VM-HDFCBK-S". */
export const businessSender = /^[A-Za-z]{2}-[A-Za-z0-9]{4,8}(?:-[STGPstgp])?$/;
export const senderHeader = /^(?:[A-Z]{2}-)?([A-Z0-9]{3,8})(?:-([STPG]))?$/;

// Money coming in
export const cameIn = /\b(?:(?:your\s+)?(?:a\/?c|acct|account|card)\b[^.!?;\n]{0,38}?\b(?:credited|cr(?:edit)?\b(?=\s+(?:inr|rs|₹)))|(?:credited|refunded|reversed)\s+(?:back\s+)?(?:to|into|in)\s+(?:(?:your|the)\s+)?(?:[\w-]+\s+){0,2}(?:a\/?c|account|card)\b|(?:transaction\s+reversed\s*[!:.-]\s*(?:on|for)\b[^;\n]{0,50}\b(?:account|a\/?c|card)\b|you(?:\s+have)?\s+received|refund\s+(?:of\s+.{1,24}?\s+)?(?:processed|credited)))/i;
export const notIn = /\b(?:debited|spent|withdrawn|you sent|will be|to be credited|may be|requested|pending|declined|failed|initiated|expected|processing|not credited|not been credited|eligible|offer|up to|could receive|beneficiary\s+(?:a\/?c|account)|(?:pay|spend)\s+to\s+(?:get|receive)|(?:reward|loyalty)\s+points|(?:your\s+)?payment\s+of\b.{0,60}\b(?:credited|received)\b.{0,60}\bcredit\s+card|towards?\s+(?:your\s+)?(?:credit\s+)?card|if\s+(?:you|your))\b/i;
export const footer = /\b(?:not you\?|if (?:not|unauthori[sz]ed|you did not recognise))/i;
export const creditFrom = /\b(?:from|merchant\s*[:\-])\s+([\p{L}\p{M}\d@._ -]{2,60}?)(?=\s+(?:via|on|upi|rrn|ref|avl|bal|to your|for|a\/c)\b|[.;,\n]|$)/iu;
export const refundBy = /\bby\s+(?!(?:ref|rrn|upi|rs|inr|neft|imps)\b)([\p{L}\p{M}][\p{L}\p{M}\d@._ -]{1,59}?)(?=\s+(?:on|via|ref|rrn|avl|bal)\b|[.;,\n]|$)/iu;

/** Where the shop or the person is named, the surest way first. `person`: the wording is that of a transfer, so it may be somebody's name. */
export const payees: Array<{ re: RegExp; person?: true }> = [
  { re: /(?:व्यापारी|दुकानदार|व्यापारी का नाम|వ్యాపారి)\s*[:\-]\s*([\p{L}\p{M}\p{N} '&.-]{2,60}?)(?:\s+(?:ref|upi)\b|[।,;]|\.(?=\s|$)|$)/iu },
  { re: /\bupi\/p2[mp]\/[0-9]{6,}\/([\p{L}\p{M}0-9@.&*'\-_ ]{2,60}?)(?:\/|\.(?=\s|$)|$)/iu },
  { re: /\b\d{2}:\d{2}(?::\d{2})?\s+([\p{L}\p{M}0-9@.&*'\-_ ]{2,60}?)\s+(?:avl|avail(?:able)?)\s+(?:lmt|limit|bal)/iu },
  { re: /\bto\s+(?:vpa\s+)?([\p{L}\p{M}0-9@.&*'\-_ ]{3,60}?)(?:\s+(?:on|refno|ref|via|for|from|info|upi)\b|[,(;\-]|\.(?=\s|$)|$)/iu, person: true },
  { re: /\bat\s+([\p{L}\p{M}0-9@.&*'\-_ ]{3,60}?)(?:\s+(?:on|refno|ref|via|for|from|info|upi)\b|[,(;\-]|\.(?=\s|$)|$)/iu },
  { re: /\btowards\s+(?:vpa\s+)?([\p{L}\p{M}0-9@.&*'\-_ ]{3,60}?)(?:\s+(?:on|refno|ref|via|for|from|info|upi)\b|[,(;\-]|\.(?=\s|$)|$)/iu },
  { re: /\binfo\s*[:\-]\s*([\p{L}\p{M}0-9@.&*'\-_ ]{3,60}?)(?:\s+(?:on|refno|ref|via|for|from|info|upi)\b|[,(;\-]|\.(?=\s|$)|$)/iu },
  { re: /\btrf to\s+(?:vpa\s+)?([\p{L}\p{M}0-9@.&*'\-_ ]{3,60}?)(?:\s+(?:on|refno|ref|via|for|from|info|upi)\b|[,(;\-]|\.(?=\s|$)|$)/iu, person: true },
  { re: /\bon\s+\d{1,2}[-/][A-Za-z]{3}[-/]\d{2,4}\s+on\s+([\p{L}\p{M}0-9@.&*'\-_ ]{3,60}?)(?:\s+(?:on|refno|ref|via|for|from|info|upi)\b|[,(;\-]|\.(?=\s|$)|$)/iu },
  { re: /;\s*([\p{L}\p{M}0-9@.&*'\-_ ]{3,60}?)\s+credited\b/iu, person: true },
  { re: /\bbeneficiary[:\-]\s*([\p{L}\p{M}0-9@.&*'\-_ ]{3,60}?)(?:\s+(?:on|refno|ref|via|for|from|info|upi)\b|[,(;\-]|\.(?=\s|$)|$)/iu, person: true },
  { re: /\bmerchant[:\-]\s*([\p{L}\p{M}0-9@.&*'\-_ ]{3,60}?)(?:\s+(?:on|refno|ref|via|for|from|info|upi|card)\b|[,(;\-]|\.(?=\s|$)|$)/iu },
  { re: /\bon\s+([\p{L}\p{M}0-9@.&*'\-_ ]{3,60}?)\s+on\s+\d{1,2}[-/][A-Za-z]{3}[-/]\d{2,4}/iu },
  { re: /\b(?:debited|spent|paid|charged|deducted|withdrawn)\b[^.]{0,60}?\bfor\s+([\p{L}\p{M}0-9@.&*'\-_ ]{3,60}?)(?:\s+(?:on|refno|ref|via|from|info|upi)\b|[,(;\-]|\.(?=\s|$)|$)/iu },
];

/** Sender names that belong to banks. Anyone else may still be right, but is asked about. */
export const banks: ReadonlySet<string> = new Set([
  'HDFCBK', 'HDFCBN', 'HDFCCC', 'HDFCBKCC', 'ICICIB', 'ICICIC', 'ICICIT', 'ICICCC', 'SBIUPI', 'SBIINB', 'SBIBNK', 'SBIPSG', 'SBIATM', 'SBICRD',
  'SBICAR', 'AXISBK', 'AXISCC', 'AXISMR', 'KOTAKB', 'KOTAKP', 'PNBSMS', 'PNBUPI', 'PNBBNK', 'BOIIND', 'BOBTXN', 'BOBUPI', 'BOBSMS', 'CANBNK',
  'CANBUP', 'UNIONB', 'UBINOB', 'IDFCFB', 'IDFCSB', 'YESBNK', 'YESBANK', 'INDBNK', 'INDSBK', 'FEDBNK', 'FEDBKN', 'RBLBNK', 'AUBANK', 'UCOBNK',
  'IOBCHN', 'IOBUPI', 'IDBIBK', 'CUBANK', 'KVBANK', 'MAHABK', 'BOMSMS', 'BANDHN', 'DCBBNK', 'SIBSMS', 'KBLBNK', 'TMBANK', 'JKBANK', 'CENTBK',
  'CBSSBI', 'HSBCIN', 'SCBANK', 'DBSBNK', 'EQUITB', 'UJJIVN', 'AIRTELB',
]);
