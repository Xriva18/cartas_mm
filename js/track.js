(function() {
  "use strict";

  var TRACK_ENDPOINT = "/.netlify/functions/track";

  function getCardCode() {
    var path = window.location.pathname;
    var match = path.match(/\/html\/([^\/]+)\.html$/i);
    return match ? match[1] : "";
  }

  function getScreenInfo() {
    return window.screen.width + "x" + window.screen.height;
  }

  function sendTrackEvent(data) {
    var payload = JSON.stringify(data);
    
    if (navigator.sendBeacon) {
      var blob = new Blob([payload], { type: "application/json" });
      navigator.sendBeacon(TRACK_ENDPOINT, blob);
    } else {
      try {
        fetch(TRACK_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true
        }).catch(function() {});
      } catch (e) {}
    }
  }

  function trackPageView() {
    var data = {
      event: "page_view",
      page: window.location.pathname,
      card_code: getCardCode(),
      referrer: document.referrer || "",
      screen: getScreenInfo(),
      language: navigator.language || ""
    };
    sendTrackEvent(data);
  }

  function trackCodeSubmit(enteredCode, isValid) {
    var data = {
      event: "code_submit",
      page: window.location.pathname,
      card_code: "",
      entered_code: enteredCode,
      is_valid: isValid,
      referrer: document.referrer || "",
      screen: getScreenInfo(),
      language: navigator.language || ""
    };
    sendTrackEvent(data);
  }

  function initTracking() {
    trackPageView();

    var form = document.getElementById("redirForm");
    var input = document.getElementById("searchInput");

    if (form && input) {
      form.addEventListener("submit", function(e) {
        var codigo = input.value.trim();
        if (codigo) {
          var isValid = false;
          if (typeof window.validCodes !== "undefined" && Array.isArray(window.validCodes)) {
            isValid = window.validCodes.includes(codigo);
          }
          trackCodeSubmit(codigo, isValid);
        }
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initTracking);
  } else {
    initTracking();
  }
})();
