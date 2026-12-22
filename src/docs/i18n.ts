/* Printed-document wording. The language is the organisation's, chosen at registration, and can be
   overridden for one document. Only languages whose wording has been written are listed as supported;
   any other language prints in English and the screen says so. Hausa, Yoruba and Igbo are not offered
   yet because they should be written or checked by native speakers, not guessed. */
import type { DocKind } from './model.ts';

export type DocLang = 'en' | 'fr' | 'es' | 'pt' | 'de' | 'sw';
export const DOC_LANGS: { code: DocLang; name: string; native: string }[] = [
  { code: 'en', name: 'English', native: 'English' }, { code: 'fr', name: 'French', native: 'Français' }, { code: 'es', name: 'Spanish', native: 'Español' },
  { code: 'pt', name: 'Portuguese', native: 'Português' }, { code: 'de', name: 'German', native: 'Deutsch' }, { code: 'sw', name: 'Swahili', native: 'Kiswahili' },
];
export const isDocLang = (c: string): c is DocLang => DOC_LANGS.some((l) => l.code === c);
/** The language a document is printed in for a given organisation language code. */
export const docLangFor = (code?: string): DocLang => { const c = (code ?? 'en').slice(0, 2).toLowerCase(); return isDocLang(c) ? c : 'en'; };

interface KindText { title: string; numberLabel: string; partyLabel: string; dateLabel: string; dueLabel?: string }
export interface Labels {
  kind: Record<DocKind, KindText>;
  reference: string; taxId: string; page: (n: number, total: number) => string; continued: string; paidStamp: string; inclTax: string;
  no: string; description: string; qty: string; quantity: string; unitPrice: string; amount: string;
  subtotal: string; discount: string; total: string; creditTotal: string; amountPaid: string; paid: string; balanceDue: string; balanceOutstanding: string;
  amountReceived: string; amountReceivedToDate: string; inWords: string; paymentDetails: string; payment: string; paymentMethod: string; paymentReference: string;
  notes: string; terms: string; receivedBy: string; date: string; authorisedSignature: string; receivedByClient: string;
  debit: string; credit: string; balance: string; creditBalance: string;
  signedElectronically: string;
  months: string[]; locale: string; symbolAfter: boolean;
}

const en: Labels = {
  kind: {
    invoice: { title: 'Invoice', numberLabel: 'Invoice no.', partyLabel: 'Billed to', dateLabel: 'Issued', dueLabel: 'Due' },
    proforma: { title: 'Proforma invoice', numberLabel: 'Proforma no.', partyLabel: 'Prepared for', dateLabel: 'Issued', dueLabel: 'Valid until' },
    quotation: { title: 'Quotation', numberLabel: 'Quote no.', partyLabel: 'Quoted to', dateLabel: 'Issued', dueLabel: 'Valid until' },
    receipt: { title: 'Receipt', numberLabel: 'Receipt no.', partyLabel: 'Received from', dateLabel: 'Date' },
    donation_receipt: { title: 'Donation receipt', numberLabel: 'Receipt no.', partyLabel: 'Received from', dateLabel: 'Date' },
    fee_receipt: { title: 'Fee receipt', numberLabel: 'Receipt no.', partyLabel: 'Received from', dateLabel: 'Date' },
    credit_note: { title: 'Credit note', numberLabel: 'Credit note no.', partyLabel: 'Credited to', dateLabel: 'Issued' },
    delivery_note: { title: 'Delivery note', numberLabel: 'Delivery no.', partyLabel: 'Delivered to', dateLabel: 'Delivered' },
    purchase_order: { title: 'Purchase order', numberLabel: 'PO no.', partyLabel: 'Supplier', dateLabel: 'Ordered', dueLabel: 'Deliver by' },
    payment_voucher: { title: 'Payment voucher', numberLabel: 'Voucher no.', partyLabel: 'Paid to', dateLabel: 'Date' },
    statement: { title: 'Statement of account', numberLabel: 'Statement no.', partyLabel: 'Account of', dateLabel: 'Statement date' },
    payment_reminder: { title: 'Payment reminder', numberLabel: 'Ref.', partyLabel: 'To', dateLabel: 'Date' },
    acknowledgement: { title: 'Acknowledgement of receipt', numberLabel: 'Ref.', partyLabel: 'To', dateLabel: 'Date' },
  },
  reference: 'Reference', taxId: 'Tax ID', page: (n, t) => `Page ${n} of ${t}`, continued: 'continued', paidStamp: 'PAID', inclTax: 'incl.',
  no: '#', description: 'Description', qty: 'Qty', quantity: 'Quantity', unitPrice: 'Unit price', amount: 'Amount',
  subtotal: 'Subtotal', discount: 'Discount', total: 'Total', creditTotal: 'Credit total', amountPaid: 'Amount paid', paid: 'Paid', balanceDue: 'Balance due', balanceOutstanding: 'Balance outstanding',
  amountReceived: 'Amount received', amountReceivedToDate: 'Amount received to date', inWords: 'In words', paymentDetails: 'Payment details', payment: 'Payment', paymentMethod: 'Payment method', paymentReference: 'Payment reference',
  notes: 'Notes', terms: 'Terms', receivedBy: 'Received by', date: 'Date', authorisedSignature: 'Authorised signature', receivedByClient: 'Received by (client)',
  debit: 'Debit', credit: 'Credit', balance: 'Balance', creditBalance: 'Credit balance',
  signedElectronically: 'Signed electronically',
  months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], locale: 'en', symbolAfter: false,
};
const fr: Labels = {
  kind: {
    invoice: { title: 'Facture', numberLabel: 'Facture n°', partyLabel: 'Facturé à', dateLabel: 'Émise le', dueLabel: 'Échéance' },
    proforma: { title: 'Facture proforma', numberLabel: 'Proforma n°', partyLabel: 'Établie pour', dateLabel: 'Émise le', dueLabel: 'Valable jusqu’au' },
    quotation: { title: 'Devis', numberLabel: 'Devis n°', partyLabel: 'Établi pour', dateLabel: 'Émis le', dueLabel: 'Valable jusqu’au' },
    receipt: { title: 'Reçu', numberLabel: 'Reçu n°', partyLabel: 'Reçu de', dateLabel: 'Date' },
    donation_receipt: { title: 'Reçu de don', numberLabel: 'Reçu n°', partyLabel: 'Reçu de', dateLabel: 'Date' },
    fee_receipt: { title: 'Reçu de frais', numberLabel: 'Reçu n°', partyLabel: 'Reçu de', dateLabel: 'Date' },
    credit_note: { title: 'Avoir', numberLabel: 'Avoir n°', partyLabel: 'Au crédit de', dateLabel: 'Émis le' },
    delivery_note: { title: 'Bon de livraison', numberLabel: 'Livraison n°', partyLabel: 'Livré à', dateLabel: 'Livré le' },
    purchase_order: { title: 'Bon de commande', numberLabel: 'Commande n°', partyLabel: 'Fournisseur', dateLabel: 'Commandé le', dueLabel: 'À livrer avant le' },
    payment_voucher: { title: 'Bon de paiement', numberLabel: 'Bon n°', partyLabel: 'Payé à', dateLabel: 'Date' },
    statement: { title: 'Relevé de compte', numberLabel: 'Relevé n°', partyLabel: 'Compte de', dateLabel: 'Date du relevé' },
    payment_reminder: { title: 'Rappel de paiement', numberLabel: 'Réf.', partyLabel: 'À', dateLabel: 'Date' },
    acknowledgement: { title: 'Accusé de réception', numberLabel: 'Réf.', partyLabel: 'À', dateLabel: 'Date' },
  },
  reference: 'Référence', taxId: 'N° fiscal', page: (n, t) => `Page ${n} sur ${t}`, continued: 'suite', paidStamp: 'PAYÉ', inclTax: 'incl.',
  no: 'N°', description: 'Désignation', qty: 'Qté', quantity: 'Quantité', unitPrice: 'Prix unitaire', amount: 'Montant',
  subtotal: 'Sous-total', discount: 'Remise', total: 'Total', creditTotal: 'Total de l’avoir', amountPaid: 'Montant payé', paid: 'Payé', balanceDue: 'Solde dû', balanceOutstanding: 'Solde restant',
  amountReceived: 'Montant reçu', amountReceivedToDate: 'Montant reçu à ce jour', inWords: 'En lettres', paymentDetails: 'Coordonnées de paiement', payment: 'Paiement', paymentMethod: 'Mode de paiement', paymentReference: 'Référence du paiement',
  notes: 'Notes', terms: 'Conditions', receivedBy: 'Reçu par', date: 'Date', authorisedSignature: 'Signature autorisée', receivedByClient: 'Reçu par (client)',
  debit: 'Débit', credit: 'Crédit', balance: 'Solde', creditBalance: 'Solde créditeur',
  signedElectronically: 'Signé électroniquement',
  months: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'], locale: 'fr', symbolAfter: true,
};
const es: Labels = {
  kind: {
    invoice: { title: 'Factura', numberLabel: 'Factura n.º', partyLabel: 'Facturado a', dateLabel: 'Emitida', dueLabel: 'Vencimiento' },
    proforma: { title: 'Factura proforma', numberLabel: 'Proforma n.º', partyLabel: 'Preparada para', dateLabel: 'Emitida', dueLabel: 'Válida hasta' },
    quotation: { title: 'Presupuesto', numberLabel: 'Presupuesto n.º', partyLabel: 'Presentado a', dateLabel: 'Emitido', dueLabel: 'Válido hasta' },
    receipt: { title: 'Recibo', numberLabel: 'Recibo n.º', partyLabel: 'Recibido de', dateLabel: 'Fecha' },
    donation_receipt: { title: 'Recibo de donación', numberLabel: 'Recibo n.º', partyLabel: 'Recibido de', dateLabel: 'Fecha' },
    fee_receipt: { title: 'Recibo de cuotas', numberLabel: 'Recibo n.º', partyLabel: 'Recibido de', dateLabel: 'Fecha' },
    credit_note: { title: 'Nota de crédito', numberLabel: 'Nota n.º', partyLabel: 'Abonada a', dateLabel: 'Emitida' },
    delivery_note: { title: 'Albarán de entrega', numberLabel: 'Entrega n.º', partyLabel: 'Entregado a', dateLabel: 'Entregado' },
    purchase_order: { title: 'Orden de compra', numberLabel: 'Orden n.º', partyLabel: 'Proveedor', dateLabel: 'Pedido', dueLabel: 'Entregar antes del' },
    payment_voucher: { title: 'Comprobante de pago', numberLabel: 'Comprobante n.º', partyLabel: 'Pagado a', dateLabel: 'Fecha' },
    statement: { title: 'Estado de cuenta', numberLabel: 'Estado n.º', partyLabel: 'Cuenta de', dateLabel: 'Fecha del estado' },
    payment_reminder: { title: 'Recordatorio de pago', numberLabel: 'Ref.', partyLabel: 'A', dateLabel: 'Fecha' },
    acknowledgement: { title: 'Acuse de recibo', numberLabel: 'Ref.', partyLabel: 'A', dateLabel: 'Fecha' },
  },
  reference: 'Referencia', taxId: 'ID fiscal', page: (n, t) => `Página ${n} de ${t}`, continued: 'continuación', paidStamp: 'PAGADO', inclTax: 'incl.',
  no: 'N.º', description: 'Descripción', qty: 'Cant.', quantity: 'Cantidad', unitPrice: 'Precio unit.', amount: 'Importe',
  subtotal: 'Subtotal', discount: 'Descuento', total: 'Total', creditTotal: 'Total del crédito', amountPaid: 'Importe pagado', paid: 'Pagado', balanceDue: 'Saldo pendiente', balanceOutstanding: 'Saldo restante',
  amountReceived: 'Importe recibido', amountReceivedToDate: 'Importe recibido a la fecha', inWords: 'En letras', paymentDetails: 'Datos de pago', payment: 'Pago', paymentMethod: 'Forma de pago', paymentReference: 'Referencia del pago',
  notes: 'Notas', terms: 'Condiciones', receivedBy: 'Recibido por', date: 'Fecha', authorisedSignature: 'Firma autorizada', receivedByClient: 'Recibido por (cliente)',
  debit: 'Débito', credit: 'Crédito', balance: 'Saldo', creditBalance: 'Saldo a favor',
  signedElectronically: 'Firmado electrónicamente',
  months: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'], locale: 'es', symbolAfter: true,
};
const pt: Labels = {
  kind: {
    invoice: { title: 'Fatura', numberLabel: 'Fatura n.º', partyLabel: 'Faturado a', dateLabel: 'Emitida', dueLabel: 'Vencimento' },
    proforma: { title: 'Fatura proforma', numberLabel: 'Proforma n.º', partyLabel: 'Preparada para', dateLabel: 'Emitida', dueLabel: 'Válida até' },
    quotation: { title: 'Orçamento', numberLabel: 'Orçamento n.º', partyLabel: 'Apresentado a', dateLabel: 'Emitido', dueLabel: 'Válido até' },
    receipt: { title: 'Recibo', numberLabel: 'Recibo n.º', partyLabel: 'Recebido de', dateLabel: 'Data' },
    donation_receipt: { title: 'Recibo de donativo', numberLabel: 'Recibo n.º', partyLabel: 'Recebido de', dateLabel: 'Data' },
    fee_receipt: { title: 'Recibo de propinas', numberLabel: 'Recibo n.º', partyLabel: 'Recebido de', dateLabel: 'Data' },
    credit_note: { title: 'Nota de crédito', numberLabel: 'Nota n.º', partyLabel: 'Creditada a', dateLabel: 'Emitida' },
    delivery_note: { title: 'Guia de entrega', numberLabel: 'Entrega n.º', partyLabel: 'Entregue a', dateLabel: 'Entregue' },
    purchase_order: { title: 'Ordem de compra', numberLabel: 'Ordem n.º', partyLabel: 'Fornecedor', dateLabel: 'Encomendado', dueLabel: 'Entregar até' },
    payment_voucher: { title: 'Comprovativo de pagamento', numberLabel: 'Comprovativo n.º', partyLabel: 'Pago a', dateLabel: 'Data' },
    statement: { title: 'Extrato de conta', numberLabel: 'Extrato n.º', partyLabel: 'Conta de', dateLabel: 'Data do extrato' },
    payment_reminder: { title: 'Lembrete de pagamento', numberLabel: 'Ref.', partyLabel: 'A', dateLabel: 'Data' },
    acknowledgement: { title: 'Aviso de receção', numberLabel: 'Ref.', partyLabel: 'A', dateLabel: 'Data' },
  },
  reference: 'Referência', taxId: 'NIF', page: (n, t) => `Página ${n} de ${t}`, continued: 'continuação', paidStamp: 'PAGO', inclTax: 'incl.',
  no: 'N.º', description: 'Descrição', qty: 'Qtd.', quantity: 'Quantidade', unitPrice: 'Preço unit.', amount: 'Valor',
  subtotal: 'Subtotal', discount: 'Desconto', total: 'Total', creditTotal: 'Total do crédito', amountPaid: 'Valor pago', paid: 'Pago', balanceDue: 'Saldo em dívida', balanceOutstanding: 'Saldo restante',
  amountReceived: 'Valor recebido', amountReceivedToDate: 'Valor recebido até à data', inWords: 'Por extenso', paymentDetails: 'Dados de pagamento', payment: 'Pagamento', paymentMethod: 'Forma de pagamento', paymentReference: 'Referência do pagamento',
  notes: 'Notas', terms: 'Condições', receivedBy: 'Recebido por', date: 'Data', authorisedSignature: 'Assinatura autorizada', receivedByClient: 'Recebido por (cliente)',
  debit: 'Débito', credit: 'Crédito', balance: 'Saldo', creditBalance: 'Saldo credor',
  signedElectronically: 'Assinado eletronicamente',
  months: ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'], locale: 'pt', symbolAfter: true,
};
const de: Labels = {
  kind: {
    invoice: { title: 'Rechnung', numberLabel: 'Rechnungs-Nr.', partyLabel: 'Rechnung an', dateLabel: 'Datum', dueLabel: 'Fällig am' },
    proforma: { title: 'Proforma-Rechnung', numberLabel: 'Proforma-Nr.', partyLabel: 'Erstellt für', dateLabel: 'Datum', dueLabel: 'Gültig bis' },
    quotation: { title: 'Angebot', numberLabel: 'Angebots-Nr.', partyLabel: 'Angebot für', dateLabel: 'Datum', dueLabel: 'Gültig bis' },
    receipt: { title: 'Quittung', numberLabel: 'Quittungs-Nr.', partyLabel: 'Erhalten von', dateLabel: 'Datum' },
    donation_receipt: { title: 'Spendenquittung', numberLabel: 'Quittungs-Nr.', partyLabel: 'Erhalten von', dateLabel: 'Datum' },
    fee_receipt: { title: 'Gebührenquittung', numberLabel: 'Quittungs-Nr.', partyLabel: 'Erhalten von', dateLabel: 'Datum' },
    credit_note: { title: 'Gutschrift', numberLabel: 'Gutschrift-Nr.', partyLabel: 'Gutschrift an', dateLabel: 'Datum' },
    delivery_note: { title: 'Lieferschein', numberLabel: 'Lieferschein-Nr.', partyLabel: 'Geliefert an', dateLabel: 'Geliefert am' },
    purchase_order: { title: 'Bestellung', numberLabel: 'Bestell-Nr.', partyLabel: 'Lieferant', dateLabel: 'Bestellt am', dueLabel: 'Lieferung bis' },
    payment_voucher: { title: 'Zahlungsbeleg', numberLabel: 'Beleg-Nr.', partyLabel: 'Gezahlt an', dateLabel: 'Datum' },
    statement: { title: 'Kontoauszug', numberLabel: 'Auszug-Nr.', partyLabel: 'Konto von', dateLabel: 'Stand' },
    payment_reminder: { title: 'Zahlungserinnerung', numberLabel: 'Az.', partyLabel: 'An', dateLabel: 'Datum' },
    acknowledgement: { title: 'Empfangsbestätigung', numberLabel: 'Az.', partyLabel: 'An', dateLabel: 'Datum' },
  },
  reference: 'Referenz', taxId: 'Steuer-Nr.', page: (n, t) => `Seite ${n} von ${t}`, continued: 'Fortsetzung', paidStamp: 'BEZAHLT', inclTax: 'inkl.',
  no: 'Nr.', description: 'Beschreibung', qty: 'Menge', quantity: 'Menge', unitPrice: 'Einzelpreis', amount: 'Betrag',
  subtotal: 'Zwischensumme', discount: 'Rabatt', total: 'Gesamt', creditTotal: 'Gutschriftsumme', amountPaid: 'Gezahlter Betrag', paid: 'Gezahlt', balanceDue: 'Offener Betrag', balanceOutstanding: 'Restbetrag',
  amountReceived: 'Erhaltener Betrag', amountReceivedToDate: 'Bisher erhaltener Betrag', inWords: 'In Worten', paymentDetails: 'Zahlungsangaben', payment: 'Zahlung', paymentMethod: 'Zahlungsart', paymentReference: 'Zahlungsreferenz',
  notes: 'Hinweise', terms: 'Bedingungen', receivedBy: 'Erhalten von', date: 'Datum', authorisedSignature: 'Unterschrift', receivedByClient: 'Empfangen (Kunde)',
  debit: 'Soll', credit: 'Haben', balance: 'Saldo', creditBalance: 'Guthaben',
  signedElectronically: 'Elektronisch signiert',
  months: ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'], locale: 'de', symbolAfter: true,
};
const sw: Labels = {
  kind: {
    invoice: { title: 'Ankara', numberLabel: 'Ankara na.', partyLabel: 'Imetolewa kwa', dateLabel: 'Tarehe', dueLabel: 'Mwisho wa malipo' },
    proforma: { title: 'Ankara ya awali', numberLabel: 'Na.', partyLabel: 'Imeandaliwa kwa', dateLabel: 'Tarehe', dueLabel: 'Inatumika hadi' },
    quotation: { title: 'Nukuu ya bei', numberLabel: 'Nukuu na.', partyLabel: 'Imetolewa kwa', dateLabel: 'Tarehe', dueLabel: 'Inatumika hadi' },
    receipt: { title: 'Risiti', numberLabel: 'Risiti na.', partyLabel: 'Imepokelewa kutoka kwa', dateLabel: 'Tarehe' },
    donation_receipt: { title: 'Risiti ya mchango', numberLabel: 'Risiti na.', partyLabel: 'Imepokelewa kutoka kwa', dateLabel: 'Tarehe' },
    fee_receipt: { title: 'Risiti ya ada', numberLabel: 'Risiti na.', partyLabel: 'Imepokelewa kutoka kwa', dateLabel: 'Tarehe' },
    credit_note: { title: 'Hati ya mkopo', numberLabel: 'Hati na.', partyLabel: 'Imetolewa kwa', dateLabel: 'Tarehe' },
    delivery_note: { title: 'Hati ya uwasilishaji', numberLabel: 'Uwasilishaji na.', partyLabel: 'Imewasilishwa kwa', dateLabel: 'Tarehe ya uwasilishaji' },
    purchase_order: { title: 'Agizo la ununuzi', numberLabel: 'Agizo na.', partyLabel: 'Muuzaji', dateLabel: 'Tarehe ya agizo', dueLabel: 'Wasilisha kabla ya' },
    payment_voucher: { title: 'Hati ya malipo', numberLabel: 'Hati na.', partyLabel: 'Amelipwa', dateLabel: 'Tarehe' },
    statement: { title: 'Taarifa ya akaunti', numberLabel: 'Taarifa na.', partyLabel: 'Akaunti ya', dateLabel: 'Tarehe ya taarifa' },
    payment_reminder: { title: 'Ukumbusho wa malipo', numberLabel: 'Kumb.', partyLabel: 'Kwa', dateLabel: 'Tarehe' },
    acknowledgement: { title: 'Uthibitisho wa kupokea', numberLabel: 'Kumb.', partyLabel: 'Kwa', dateLabel: 'Tarehe' },
  },
  reference: 'Kumbukumbu', taxId: 'Namba ya kodi', page: (n, t) => `Ukurasa ${n} kati ya ${t}`, continued: 'inaendelea', paidStamp: 'IMELIPWA', inclTax: 'pamoja na',
  no: 'Na.', description: 'Maelezo', qty: 'Idadi', quantity: 'Idadi', unitPrice: 'Bei ya kila moja', amount: 'Kiasi',
  subtotal: 'Jumla ndogo', discount: 'Punguzo', total: 'Jumla', creditTotal: 'Jumla ya mkopo', amountPaid: 'Kiasi kilicholipwa', paid: 'Kimelipwa', balanceDue: 'Salio linalodaiwa', balanceOutstanding: 'Salio lililobaki',
  amountReceived: 'Kiasi kilichopokelewa', amountReceivedToDate: 'Kiasi kilichopokelewa hadi sasa', inWords: 'Kwa maneno', paymentDetails: 'Maelezo ya malipo', payment: 'Malipo', paymentMethod: 'Njia ya malipo', paymentReference: 'Kumbukumbu ya malipo',
  notes: 'Maelezo', terms: 'Masharti', receivedBy: 'Imepokelewa na', date: 'Tarehe', authorisedSignature: 'Sahihi iliyoidhinishwa', receivedByClient: 'Imepokelewa na (mteja)',
  debit: 'Deni', credit: 'Mkopo', balance: 'Salio', creditBalance: 'Salio la mkopo',
  signedElectronically: 'Imesainiwa kielektroniki',
  months: ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ago', 'Sep', 'Okt', 'Nov', 'Des'], locale: 'sw', symbolAfter: false,
};
export const LABELS: Record<DocLang, Labels> = { en, fr, es, pt, de, sw };
export const labelsFor = (lang?: string): Labels => LABELS[docLangFor(lang)];
