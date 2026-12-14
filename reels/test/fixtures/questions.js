module.exports = { courses: [
  { id: 'c10-science-as', subject: 'Science', class: 10, medium: 'Assamese', chapters: [
    { no: 1, title: 'Chemical Reactions', context: 'Notes', sections: [{ title: 'A', questions: [
      { id: 't1', no: 1, text: 'Why is magnesium ribbon cleaned before burning in air?' },
      { id: 't2', no: 2, text: 'Write the balanced equation for the reaction of iron with steam.' },
      { id: 'fig1', no: 3, text: 'Observe the figure shown below and name the gas evolved here.' }
    ] }] },
    { no: 2, title: 'Locked chapter', locked: true, sections: [] }
  ] },
  { id: 'c10-maths-en', subject: 'Mathematics', class: 10, chapters: [
    { no: 1, title: 'Real Numbers', sections: [{ title: 'B', questions: [
      { id: 'm1', no: 1, text: 'Prove that root 2 is an irrational number.' } ] }] } ] },
  { id: 'c10-arabic', subject: 'Arabic', class: 10, chapters: [{ no: 1, title: 'X', sections: [{ title: 'C', questions: [{ id: 'a1', no: 1, text: 'Some arabic question here ok' }] }] }] },
  { id: 'c6-science', subject: 'Science', class: 6, chapters: [{ no: 1, title: 'Y', sections: [{ title: 'D', questions: [{ id: 's6', no: 1, text: 'What is a living thing exactly?' }] }] }] }
] };
