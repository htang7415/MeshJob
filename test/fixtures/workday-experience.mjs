// Minimal markup and request shapes from the round-one My Experience captures.
export const workdayExperience=`
<header>
  <a data-automation-id="logoLink"><img alt=" careers home"></a>
  <div data-automation-id="headerTitle"><h1>Careers at Workday</h1></div>
</header>
<div data-automation-id="applyFlowMyExpPage">
  <div role="group" aria-labelledby="Work-Experience-section">
    <h3 id="Work-Experience-section">Work Experience</h3>
    <button data-automation-id="add-button">Add</button>
  </div>
  <div role="group" aria-labelledby="Education-section">
    <h3 id="Education-section">Education</h3>
    <button data-automation-id="add-button">Add</button>
  </div>
  <div role="group" aria-labelledby="Skills-section">
    <h3 id="Skills-section">Skills</h3>
    <div data-automation-id="formField-skills">
      <div data-automation-id="multiSelectContainer"><input id="skills--skills" placeholder="Search"></div>
    </div>
  </div>
  <div role="group" aria-labelledby="Resume/CV-section">
    <h3 id="Resume/CV-section">Resume/CV</h3>
    <div data-automation-id="formField-">
      <label for="resumeAttachments--attachments">Upload a file (5MB max)<abbr>*</abbr></label>
      <div data-automation-id="attachments-FileUpload">
        <div data-automation-id="file-upload-drop-zone">
          Drop files here
          <button type="button" id="resumeAttachments--attachments" data-automation-id="select-files">Select files</button>
          <input type="file" data-automation-id="file-upload-input-ref" multiple hidden>
        </div>
      </div>
    </div>
  </div>
</div>`;

// Round-two My Experience snapshot with empty optional groups and a standalone social URL.
export const optionalWorkdayExperience=`
<div data-automation-id="applyFlowMyExpPage">
  <div role="group" aria-labelledby="Work-History-(Optional)-section">
    <h4 id="Work-History-(Optional)-section">Work History (Optional)</h4>
    <div><button type="button" data-automation-id="add-button">Add</button></div>
  </div>
  <div role="group" aria-labelledby="Education-(Optional)-section">
    <h4 id="Education-(Optional)-section">Education (Optional)</h4>
    <div><button type="button" data-automation-id="add-button">Add</button></div>
  </div>
  <div role="group" aria-labelledby="Social-Network-URLs-section">
    <h4 id="Social-Network-URLs-section">Social Network URLs</h4>
    <div data-automation-id="formField-linkedInAccount">
      <label for="socialNetworkAccounts--linkedInAccount">Please provide the URL to your LinkedIn profile.</label>
      <div><input id="socialNetworkAccounts--linkedInAccount" name="linkedInAccount" type="text"></div>
    </div>
  </div>
</div>`;

// Options and readback from the round-five My Experience captures.
export const roundFiveExperience={
  rockwellDegrees:['GED (High School Equivalent)','Associates (+1 to +3 yrs)','Bachelors (+3 to +4 yrs)','Masters (+2 or +3 yrs)'],
  workdayDegrees:['Bachelor of Arts','Bachelor of Engineering','Bachelor of Science'],
  adobeSkills:['Structured Query Language (SQL)','U-SQL','Structured Query Language (SQL) Development'],
  studies:['Computer and Information Science','Computer Science'],
  months:['3','6','2'],
  promptCheckbox:'we9y1v'
};

export const experienceDraftRequests=[
  {tenant:'rockwellautomation',cluster:'wd1',section:'workexperiences'},
  {tenant:'adobe',cluster:'wd5',section:'workexperiences'},
  {tenant:'intel',cluster:'wd1',section:'educations'},
  {tenant:'crowdstrike',cluster:'wd5',section:'educations'}
];

// Structural markup from the Adobe My Experience snapshot, without generated CSS classes.
export const workdayFromMonthYear=`
<div data-automation-id="workExperience-4">
  <div data-automation-id="formField-startDate">
    <label for="workExperience-4--startDate">From</label>
    <div id="workExperience-4--startDate" role="group" data-automation-id="dateInputWrapper">
      <div tabindex="-1">
        <div id="workExperience-4--startDate-dateSectionMonth" tabindex="-1">
          <div aria-hidden="true" data-automation-id="dateSectionMonth-display">MM</div>
          <input role="spinbutton" aria-label="Month" aria-valuemax="12" aria-valuemin="1" aria-valuetext="MM"
            aria-required="true" id="workExperience-4--startDate-dateSectionMonth-input" data-automation-id="dateSectionMonth-input">
        </div>
        /
        <div id="workExperience-4--startDate-dateSectionYear" tabindex="0">
          <div aria-hidden="true" data-automation-id="dateSectionYear-display">YYYY</div>
          <input role="spinbutton" aria-label="Year" aria-valuemax="9999" aria-valuemin="1" aria-valuetext="YYYY"
            aria-required="true" id="workExperience-4--startDate-dateSectionYear-input" tabindex="-1" data-automation-id="dateSectionYear-input">
        </div>
      </div>
      <div aria-label="Calendar" data-automation-id="dateIcon" role="button" tabindex="0">Calendar</div>
    </div>
  </div>
</div>`;

// The page keeps draft text visible while its validation state reads the committed value.
export const workdayValidationForm = `<!doctype html><title>Workday validation</title>
<meta property="og:site_name" content="Sandbox Employer"><h1>Software Engineer</h1>
<main data-automation-id="applyFlowMyExpPage">
  <section data-automation-id="workExperienceSection"><h2>Work Experience</h2>
    <div data-automation-id="workExperience-1">
      <label for="job1">Job Title</label><input id="job1" value="Programmer">
      <label for="company1">Company</label><input id="company1">
    </div>
    <button type="button" id="addExperience" aria-label="Add Another Work Experience">+</button>
  </section>
  <section data-automation-id="educationSection"><h2>Education</h2>
    <div data-automation-id="education-1">
      <div data-automation-id="formField-educationFrom"><label for="year">From *</label>
        <div data-automation-id="dateInputWrapper"><input id="year" data-automation-id="dateSectionYear-input" value="2024" aria-invalid="true"></div>
        <p data-automation-id="errorMessage">Error: The field From is required and must have a value.</p>
      </div>
      <div data-automation-id="formField-educationTo"><label>To *</label>
        <div data-automation-id="dateInputWrapper">
          <input id="month" data-automation-id="dateSectionMonth-input" required><input id="day" data-automation-id="dateSectionDay-input" required>
          <input id="end" data-automation-id="dateSectionYear-input" required>
        </div>
      </div>
    </div>
  </section>
  <section data-automation-id="formField-phone"><label for="phone">Phone Number *</label>
    <input type="tel" id="phone" required aria-invalid="true"><p data-automation-id="errorMessage">Error: The field Phone Number is required and must have a value.</p>
  </section>
  <section data-automation-id="formField-city"><label for="city">City *</label>
    <input id="city" required><p data-automation-id="errorMessage" hidden>Error: Enter a supported city.</p>
  </section>
  <section><h2>Resume/CV</h2><div data-automation-id="file-upload-drop-zone">
    <button type="button" id="selectFiles">Select files</button>
  </div></section>
</main>
<script>
  document.getElementById('addExperience').onclick=event=>{
    event.currentTarget.insertAdjacentHTML('beforebegin','<div data-automation-id="workExperience-2">'+
      '<label for="job2">Job Title</label><input id="job2"><label for="company2">Company</label><input id="company2">'+
      '<label for="location2">Location</label><input id="location2">'+
      '<label for="current2">I am currently working here</label><input type="checkbox" id="current2">'+
      '<label for="description2">Role Description</label><textarea id="description2"></textarea></div>');
  };
  window.formState={};
  window.typed={};
  for(const input of document.querySelectorAll('#year,#phone,#city')) {
    const field=input.closest('[data-automation-id^="formField-"]');
    const error=field.querySelector('[data-automation-id="errorMessage"]');
    const expected={year:'2024',phone:'3125550147'}[input.id];
    let stage=0, typed='';
    input.onkeydown=event=>{stage=event.key.length===1?1:0;};
    input.onbeforeinput=event=>{stage=stage===1&&event.inputType==='insertText'?2:0;};
    input.oninput=event=>{
      if(!input.value) typed='';
      stage=stage===2&&event.inputType==='insertText'?3:0;
    };
    input.onkeyup=event=>{
      if(stage===3) {typed+=event.key;window.typed[input.id]=typed;}
      stage=0;
    };
    input.onblur=()=>setTimeout(()=>{
      const accepted=!!expected&&typed===expected&&input.value===expected;
      if(accepted) window.formState[input.id]=input.value;
      input.setAttribute('aria-invalid',String(!accepted));
      error.hidden=accepted;
    },0);
  }
  document.getElementById('month').onblur=()=>{
    const values=['month','day','end'].map(id=>document.getElementById(id).value);
    if(values.every(Boolean)) window.formState.fullDate=values;
  };
  document.getElementById('selectFiles').onclick=event=>{
    const button=event.currentTarget;
    setTimeout(()=>{
      const input=document.createElement('input');
      input.type='file';input.accept='.pdf';input.hidden=true;
      button.after(input);
      input.onchange=()=>{
        const item=document.createElement('div');
        item.dataset.automationId='file-upload-item';
        item.textContent=input.files[0]?.name;
        button.parentElement.after(item);
        input.remove();
        button.remove();
      };
    },0);
  };
</script>`;
