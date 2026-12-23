import type { OwnerProduct, LocaleCode } from '../http/api-client.service';
export type Product = Pick<
  OwnerProduct,
  | 'id'
  | 'categoryId'
  | 'name'
  | 'description'
  | 'imageUrl'
  | 'translations'
  | 'modifiers'
  | 'allergens'
  | 'currency'
  | 'price'
>;
export interface Menu {
  company: string;
  branch: string;
  table: string;
  subtitle?: string;
  categories: { id: string; name: string }[];
  products: Product[];
}
export const rates: Record<string, number> = { CLP: 1, USD: 950, EUR: 1050, BRL: 170, HTG: 7.25 };
export const languages = {
  es: 'Español',
  en: 'English',
  fr: 'Français',
  ht: 'Kreyòl',
  pt: 'Português',
  it: 'Italiano',
};
export const texts = [
  'Nuestra carta|Our menu|Notre carte|Meni nou|Nosso cardápio|Il nostro menù',
  'Buscar platos…|Search dishes…|Rechercher un plat…|Chèche manje…|Buscar pratos…|Cerca piatti…',
  'Ver detalle|Details|Détails|Detay|Ver detalhes|Dettagli',
  'Alérgenos declarados|Declared allergens|Allergènes déclarés|Alèjèn deklare|Alérgenos declarados|Allergeni dichiarati',
  'Opciones disponibles|Available options|Options disponibles|Opsyon disponib|Opções disponíveis|Opzioni disponibili',
  'Añadir al pedido|Add to order|Ajouter à la commande|Ajoute nan kòmand lan|Adicionar ao pedido|Aggiungi al conto',
  'Ver pedido|View order|Voir la commande|Gade kòmand lan|Ver pedido|Vedi ordine',
  'Sin resultados|No results|Aucun résultat|Pa gen rezilta|Sem resultados|Nessun risultato',
  'Carta no disponible|Menu unavailable|Carte indisponible|Meni pa disponib|Cardápio indisponível|Menù non disponibile',
  'Sin información|No information|Non renseigné|Pa gen enfòmasyon|Sem informação|Informazioni assenti',
  'Conversión de ejemplo|Sample conversion|Conversion indicative (démo)|Egzanp konvèsyon|Conversão de exemplo|Conversione di esempio',
  'Cobro en|Charged in|Paiement en|Peye an|Cobrança em|Pagamento in',
  'Cerrar|Close|Fermer|Fèmen|Fechar|Chiudi',
  'Moneda|Currency|Devise|Lajan|Moeda|Valuta',
  'Idioma|Language|Langue|Lang|Idioma|Lingua',
  'Pedidos próximamente|Ordering coming soon|Commandes bientôt disponibles|Kòmand ap disponib byento|Pedidos em breve|Ordini prossimamente',
].map((x) => x.split('|'));
export function matches(p: Product, lang: LocaleCode, q: string) {
  const text = p.translations[lang] ?? p;
  const normalize = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  return normalize(text.name + ' ' + text.description).includes(normalize(q));
}
export function convert(n: number, from: string, to: string) {
  return (n * rates[from]) / rates[to];
}
