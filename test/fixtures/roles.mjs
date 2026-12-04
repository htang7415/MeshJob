// Authored evaluation fixtures. IDs and labels are fixed separately from the production alias list.
// "true" means the initial filter should retain the job for review, independent of final fit.
export const roleGroups = [
  ['Software engineer',[
    ['Backend Engineer, Identity','Build a security APIs service.',true],['Full Stack Engineer','Develop a public web portal.',true],
    ['SDE II','Design and maintain cloud services.',true],['Software Developer','Maintain scientific software.',true],
    ['Platform','Work as a software engineer maintaining deployment tooling.',true],['Applications Programmer','Implement Java applications.',true],
    ['Software Sales Manager','Lead outbound sales of software.',false],['Electrical Design Engineer','Design utility substations.',false],
    ['CNC Programmer','Program machine tools.',false],['Technical Writer','Write API documentation.',false],['Environmental Engineer','Plan water-treatment systems.',false]
  ]],
  ['AI Infra',[
    ['Inference Performance Engineer','Optimize LLM inference and runtime latency.',true],['ML Systems Engineer','Own a distributed training stack.',true],
    ['AI Infrastructure Engineer','Operate GPU clusters.',true],['Machine Learning Platform Engineer','Deliver model serving infrastructure.',true],
    ['Infrastructure','Support ML training clusters and storage.',true],['Model Serving Developer','Deploy low-latency models.',true],
    ['Generative AI Content Lead','Lead AI content and editorial experiments.',false],['Research Recruiter','Recruit deep learning researchers.',false],
    ['Data Center Electrician','Install electrical circuits.',false],['Applied Statistician','Analyze survey trends without an infrastructure role.',false]
  ]],
  ['Product designer',[
    ['UX Designer','Design flows for a customer-facing product.',true],['Experience Designer','Design a healthcare service interface.',true],
    ['Interaction Designer','Prototype workflows in a B2B product.',true],['UI Designer','Design web application interfaces.',true],
    ['Product Design Lead','Lead interaction and visual design for the mobile app.',true],['Design','Design product details and test prototypes.',true],
    ['Industrial Product Designer','Design packaging for physical tools when the candidate preference is UI.',false],['UX Research Operations Manager','Manage interview operations.',false],
    ['Graphic Production Artist','Lay out print advertisements.',false],['Product Marketing Manager','Position products and produce campaigns.',false]
  ]],
  ['Data analyst',[
    ['Business Intelligence Analyst','Analyze metrics and maintain dashboards.',true],['Quantitative Insights Analyst','Analyze churn and usage.',true],
    ['Analytics Analyst','Report on product cohorts.',true],['Decision Support Analyst','Run SQL reports and explain performance.',true],
    ['Analyst','Evaluate operational trends and prepare reports.',true],['Reporting Specialist','Build datasets and reports.',true],
    ['Data Privacy Counsel','Advise on data privacy regulations.',false],['Data Entry Assistant','Enter paper form data.',false],
    ['Tax Analyst','Calculate tax filings.',false],['Security Operations Analyst','Monitor cyber incident alerts.',false]
  ]]
];
