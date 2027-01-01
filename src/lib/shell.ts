/** L'application défile dans son propre cadre, jamais avec la page du navigateur. */
export const scrollAppToTop = () => document.querySelector('.rova-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });

/** Hauteur réelle de l'application. Sur iPhone installé, `innerHeight` oublie la barre de l'heure. */
export const appHeight = () => document.querySelector<HTMLElement>('.rova-shell')?.clientHeight || window.innerHeight;

function canScroll(target: EventTarget | null): boolean {
  for (let el = target as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
    if (el.matches?.('.gm-style, .leaflet-container')) return true;
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

/** Empêche la page entière de glisser sous le doigt ; les listes et la carte gardent leur mouvement. */
export function lockPage() {
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length === 1 && e.cancelable && !canScroll(e.target)) e.preventDefault();
    },
    { passive: false }
  );
  window.addEventListener('scroll', () => {
    // Le clavier de l'iPhone décale la page exprès : on ne la ramène qu'une fois le champ quitté.
    if (window.scrollY !== 0 && !document.activeElement?.matches('input, textarea, select')) window.scrollTo(0, 0);
  });
}
