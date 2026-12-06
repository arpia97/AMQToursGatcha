export function quizTitleSource(value) {
  if (value === 'amq-export' || value === 'saved-amq-export') return 'AMQ JSON';
  if (value === 'amq-master-sheet') return 'Google Sheets';
  if (value === 'amq-plus') return 'AMQ+';
  return 'Unverified';
}
