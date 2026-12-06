// Public posting identities, titles, places and dates from the Ashby recall snapshots.
const posting = (board,id,title,publishedAt,location,addressLocality,addressRegion) => ({
  title, publishedAt, location, jobUrl:'https://jobs.ashbyhq.com/'+board+'/'+id,
  address:{postalAddress:{addressLocality,addressRegion,addressCountry:'United States'}}
});
const beacon = (...fields) => posting('beaconai',...fields,'San Carlos  - Hybrid','San Carlos','California');
const megazone = (...fields) => posting('megazone',...fields,'Rochester, NY','Rochester','New York');

export const beaconReposts = [
  {
    oldId:'6037c4c2-ec33-4d9a-903b-63e3387faa10',
    closedAt:'2026-11-30T19:54:39.802Z',
    posting:beacon('1b6dcf1b-ee17-4f92-b819-4d68c9b29a24','Senior Software Engineer, Backend ','2026-11-30T19:48:00.360+00:00')
  },
  {
    oldId:'dcd30454-b8c7-4a13-b0dd-ec590b5632fd',
    closedAt:'2026-12-01T00:40:30.029Z',
    posting:beacon('7b0ab07f-3a5d-4ba1-9728-36cc3d69f44f','Software Engineer, iOS/Mobile','2026-12-01T00:03:52.871+00:00')
  }
];

export const megazonePostings = [
  megazone('f6137aee-7d4c-4acd-9d8d-20ef24eaf2ed','Full Stack Engineer','2026-11-25T17:25:21.156+00:00'),
  megazone('cae79248-f874-4ceb-9ed5-88df7267d9d1','Sr. AI FDE ','2026-12-03T21:45:56.474+00:00')
];
