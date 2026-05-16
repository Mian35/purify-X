export const roleUpdateTemplate = (userName, companyName, previousRole, newRole) => {
  return `<!DOCTYPE html>
<html>
  <head>
    <title>Role Update Notification</title>
  </head>
  <body
    style="
      font-family: Arial, sans-serif;
      background-color: #f3f4f6;
      padding: 20px 0px;
      margin: 0;
    "
  >
    <!-- Email Container -->
    <div
      style="
        max-width: 600px;
        margin: 20px auto;
        background: white;
        padding: 40px 20px;
        border-radius: 8px;
        box-shadow: 0 0 10px rgba(0, 0, 0, 0.1);
        text-align: center;
      "
    >
      <!-- Logo -->
      <div
        style="
          display: flex;
          align-items: center;
          justify-content: center;
          padding-bottom: 30px;
        "
      >
        <svg width="131" height="37" viewBox="0 0 131 37" fill="none" xmlns="http://www.w3.org/2000/svg">
<path fill-rule="evenodd" clip-rule="evenodd" d="M20.0391 28.1916V7.89746H0.0390625V11.9563H16.0391V28.1916H20.0391Z" fill="url(#paint0_linear_7697_43125)"/>
<path fill-rule="evenodd" clip-rule="evenodd" d="M0.0390625 28.1919L12.3593 28.1919C13.4038 26.7298 14.0184 24.9396 14.0184 23.0058C14.0184 18.073 10.0196 14.0742 5.08686 14.0742C3.21362 14.0742 1.47507 14.6509 0.0390646 15.6364L0.0390625 28.1919Z" fill="url(#paint1_linear_7697_43125)"/>
<path d="M29.7973 26.0449V9.17532H36.5451C40.5843 9.17532 43.0316 11.2662 43.0316 14.6876C43.0316 18.1091 40.5843 20.2237 36.5451 20.2237H33.4088V26.0449H29.7973ZM33.4088 17.1824H36.3313C38.2321 17.1824 39.3251 16.3271 39.3251 14.6876C39.3251 13.0482 38.2321 12.2166 36.3313 12.2166H33.4088V17.1824ZM49.1727 26.33C46.5353 26.33 44.9909 24.5718 44.9909 21.5068V13.3096H48.5549V20.6752C48.5549 22.6472 49.1489 23.5026 50.4319 23.5026C51.8813 23.5026 52.7367 22.5284 52.7367 20.5088V13.3096H56.3007V26.0449H53.0455L52.998 23.9778C52.3565 25.546 51.0497 26.33 49.1727 26.33ZM59.4232 26.0449V13.3096H62.7972L62.8922 15.8519C63.3912 14.0699 64.3653 13.3096 65.9097 13.3096H67.074V16.2558H65.9097C63.9139 16.2558 62.9872 16.9924 62.9872 18.8932V26.0449H59.4232ZM68.8652 11.7414V8.8902H72.548V11.7414H68.8652ZM68.9365 26.0449V13.3096H72.5005V26.0449H68.9365ZM76.3242 26.0449V16.4459H74.4709V13.7848H76.3242V13.1432C76.3242 10.6247 77.6548 9.17532 80.5297 9.17532H83.2384V11.8364H81.2901C80.2921 11.8364 79.8882 12.3354 79.8882 13.3096V13.7848H83.0483V16.4459H79.8882V26.0449H76.3242ZM86.6186 29.6089V26.9478H88.3056C89.1134 26.9478 89.446 26.7577 89.6836 26.14L89.945 25.4034H88.9708L84.504 13.3096H88.1392L91.0617 22.077L93.7941 13.3096H97.4294L92.5348 27.2567C91.9646 28.9436 90.9667 29.6089 89.0421 29.6089H86.6186Z" fill="#3E3941"/>
<path d="M97.9336 26.0449L103.66 17.5864L97.9811 9.17532H102.163L105.846 14.854L109.433 9.17532H113.639L107.96 17.5388L113.71 26.0449H109.505L105.798 20.2712L102.139 26.0449H97.9336Z" fill="url(#paint2_linear_7697_43125)"/>
<path d="M119.813 9.04492V4.38796H118.229V3.3742H122.466V4.38796H120.882V9.04492H119.813ZM123.227 3.3742H124.28L126.015 6.37588H126.078L127.812 3.3742H128.874V9.04492H127.812V6.24916L127.876 5.29876H127.812L126.371 7.84108H125.729L124.28 5.29876H124.217L124.28 6.24916V9.04492H123.227V3.3742Z" fill="#3E3941"/>
<defs>
<linearGradient id="paint0_linear_7697_43125" x1="20.0391" y1="7.89746" x2="-0.252894" y2="27.8953" gradientUnits="userSpaceOnUse">
<stop stop-color="#3A27C9"/>
<stop offset="1" stop-color="#998EE9"/>
</linearGradient>
<linearGradient id="paint1_linear_7697_43125" x1="10.3115" y1="15.1907" x2="-1.25485" y2="31.9374" gradientUnits="userSpaceOnUse">
<stop stop-color="#7668E2"/>
<stop offset="1" stop-color="#998EE9"/>
</linearGradient>
<linearGradient id="paint2_linear_7697_43125" x1="71.0391" y1="53.0084" x2="80.2066" y2="1.68238" gradientUnits="userSpaceOnUse">
<stop stop-color="#A49CE6"/>
<stop offset="1" stop-color="#3A27C9"/>
</linearGradient>
</defs>
</svg>
      </div>

      <!-- Main Content -->
      <h2
        style="
          color: #333;
          font-size: 32px;
          font-weight: 600;
          margin: 0 0 30px 0;
          font-family: Arial, sans-serif;
        "
      >
        Role Update Notification
      </h2>

      <p
        style="
          font-size: 18px;
          font-weight: 500;
          color: #666;
          margin: 0 0 10px 0;
          font-family: Arial, sans-serif;
        "
      >
        Dear ${name},
      </p>

      <p
        style="
          font-size: 16px;
          font-weight: 400;
          color: #666;
          margin: 0 0 30px 0;
          font-family: Arial, sans-serif;
          line-height: 1.6;
        "
      >
        We're writing to inform you of an update to your role.
      </p>

      <!-- Role Transition Box -->
      <div
        style="
          background-color: #f9fafb;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          padding: 20px;
          margin: 30px 0;
          display: inline-block;
          min-width: 300px;
        "
      >
        <h3
          style="
            color: #374151;
            font-size: 16px;
            font-weight 400;
            margin: 0 0 15px 0;
            font-family: Arial, sans-serif;
          "
        >
          Role Transition
        </h3>
        
        <div
          style="
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 15px;
          "
        >
          <!-- Previous Role -->
          <div style="text-align: center;">
            <div
              style="
                background-color: white;
                color: #374151;
                font-size: 12px;
                font-weight: 500;
                padding: 4px 8px;
                border-radius: 40px;
                border: 1px solid #e5e7eb;
                margin-bottom: 8px;
                font-family: Arial, sans-serif;
              "
            >
              Previous Role
            </div>
            <div
              style="
                color: #374151;
                font-size: 14px;
                font-weight: 500;
                font-family: Arial, sans-serif;
              "
            >
              ${previousRole}
            </div>
          </div>

          <!-- Arrow -->
          <div
            style="
              color: #3A27C9;
              font-size: 24px;
              font-weight: bold;
            "
          >
            →
          </div>

          <!-- New Role -->
          <div style="text-align: center;">
            <div
              style="
                background-color: #3A27C9;
                color: white;
                font-size: 12px;
                font-weight: 500;
                padding: 4px 8px;
                border-radius: 40px;
                margin-bottom: 8px;
                font-family: Arial, sans-serif;
              "
            >
              Previous Role
            </div>
            <div
              style="
                color: #374151;
                font-size: 14px;
                font-weight: 500;
                font-family: Arial, sans-serif;
              "
            >
              ${role}
            </div>
          </div>
        </div>
      </div>

      <!-- Terms Notice -->
      <p
        style="
          font-size: 12px;
          color: #999;
          line-height: 1.6;
          margin: 40px 0 20px 0;
          font-family: Arial, sans-serif;
        "
      >
        Please note that by completing your sign-up you are agreeing to our
        <a
          href="#"
          style="color: #333; text-decoration: underline;"
        >
          Terms of Service
        </a>
        and
        <a
          href="#"
          style="color: #333; text-decoration: underline;"
        >
          Privacy Policy
        </a>
      </p>

      <!-- Footer -->
      <p
        style="
          font-size: 12px;
          color: #666;
          text-align: center;
          margin: 0;
          font-family: Arial, sans-serif;
        "
      >
        © 2025 PurifyX
      </p>
    </div>
  </body>
</html>
`;
};