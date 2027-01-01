import Toybox.Activity;
import Toybox.Application;
import Toybox.Background;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// Meldet Start und Ende eines Trainings an Showed Up. Das Feld läuft in jedem Trainingsprofil, in dem es liegt.
// Start und Lebenszeichen schickt das Feld selbst, das Ende der Hintergrunddienst, weil das Feld da schon zu ist.
(:background)
module Sender {
    const URL = "https://mdfjicnpxykcghdzljuv.supabase.co/functions/v1/device";

    function post(body as Dictionary<Object, Object>, done as Method(code as Number, data as Dictionary or String or Null) as Void) as Boolean {
        var code = Application.Properties.getValue("code");
        if (!(code instanceof String) || code.length() == 0) { return false; }
        Communications.makeWebRequest(URL, body, {
            :method => Communications.HTTP_REQUEST_METHOD_POST,
            :headers => { "Content-Type" => Communications.REQUEST_CONTENT_TYPE_JSON, "x-device-code" => code },
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        }, done);
        return true;
    }
}

(:background)
class LiveApp extends Application.AppBase {
    function initialize() { AppBase.initialize(); }

    (:typecheck(disableBackgroundCheck))
    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        Background.registerForActivityCompletedEvent();
        return [new LiveField()];
    }

    function getServiceDelegate() as [System.ServiceDelegate] { return [new EndService()]; }
}

(:background)
class EndService extends System.ServiceDelegate {
    function initialize() { ServiceDelegate.initialize(); }

    function onActivityCompleted(activity as { :sport as Activity.Sport, :subSport as Activity.SubSport }) as Void {
        var ago = 0;
        var end = Application.Storage.getValue("end"); // letzter Halt der Stoppuhr
        if (end instanceof Number) { ago = Time.now().value() - end; }
        if (!Sender.post({ "event" => "stop", "ago" => ago }, method(:onDone))) { Background.exit(null); }
    }

    function onDone(code as Number, data as Dictionary or String or Null) as Void { Background.exit(null); }
}
