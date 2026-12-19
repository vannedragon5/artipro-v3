const A4_LARGEUR = 210; // mm
const A4_HAUTEUR = 297; // mm

// Capture le document affiché (DOM réel) et le convertit en PDF A4 multipage.
// Les bibliothèques sont chargées à la demande pour ne pas alourdir l'app.
export async function genererPdf(element) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
  ]);
  const canvas = await html2canvas(element, {
    scale: 2,
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false,
    windowWidth: element.scrollWidth,
  });
  const image = canvas.toDataURL('image/jpeg', 0.95);
  const hauteur = (canvas.height * A4_LARGEUR) / canvas.width;

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = 0;
  let reste = hauteur - A4_HAUTEUR;
  pdf.addImage(image, 'JPEG', 0, y, A4_LARGEUR, hauteur);
  while (reste > 0) {
    y -= A4_HAUTEUR;
    pdf.addPage();
    pdf.addImage(image, 'JPEG', 0, y, A4_LARGEUR, hauteur);
    reste -= A4_HAUTEUR;
  }
  return pdf.output('blob');
}

// Génère le PDF puis le partage via la feuille de partage du téléphone
// (WhatsApp apparaît dans la liste). Repli ordinateur : téléchargement.
export async function partagerPdf(element, nomFichier, texte = '') {
  const blob = await genererPdf(element);
  const fichier = new File([blob], `${nomFichier}.pdf`, { type: 'application/pdf' });

  if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
    await navigator.share({ files: [fichier], title: nomFichier, text: texte });
    return 'partage';
  }

  // Pas de partage de fichiers possible (bureau) : télécharger le PDF.
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${nomFichier}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'telecharge';
}
