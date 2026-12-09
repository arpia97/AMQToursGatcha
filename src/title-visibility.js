// Commit 98c5135 first applied the hidden default to new MAX and quiz titles.
const incorrectDefaultsSince=Date.parse('2026-11-28T18:34:34Z');
const migration='earned-title-visibility-defaults-v1';

export function restoreTitleVisibilityDefaults(e){
  if(e.one('SELECT 1 FROM catalog_meta WHERE key=?',migration))return;
  e.tx(()=>{
    // A save made since a MAX award was earned controls that title.
    e.run(`UPDATE card_title_awards AS a SET hidden=0
      WHERE a.hidden=1 AND a.at>=? AND NOT EXISTS (
        SELECT 1 FROM receipts r WHERE r.scope=a.player||':equip-titles' AND r.at>=a.at
      )`,incorrectDefaultsSince);
    const cardTitles=e.one('SELECT changes() AS n').n;

    // A later faster score can change best_at, so use the saved title list
    // to distinguish a chosen quiz preference from an automatic one.
    e.run(`DELETE FROM profile_title_preferences AS t
      WHERE t.hidden=1 AND substr(t.quiz,1,17)!='anime-collection:'
        AND EXISTS (
          SELECT 1 FROM quiz_progress p JOIN quizzes q ON q.id=p.quiz
          WHERE p.player=t.player AND p.quiz=t.quiz AND p.best=20 AND q.title!='' AND COALESCE(p.best_at,p.at)>=?
        ) AND NOT EXISTS (
          SELECT 1 FROM json_each((
            SELECT r.result FROM receipts r WHERE r.scope=t.player||':equip-titles'
            ORDER BY r.at DESC,r.rowid DESC LIMIT 1
          ),'$.titles') AS saved WHERE json_extract(saved.value,'$.quiz')=t.quiz
        )`,incorrectDefaultsSince);
    const quizTitles=e.one('SELECT changes() AS n').n;
    e.run('INSERT INTO catalog_meta VALUES(?,?)',migration,JSON.stringify({cardTitles,quizTitles}));
  });
}
