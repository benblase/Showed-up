import Toybox.Activity;
import Toybox.Application;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

class LiveField extends WatchUi.SimpleDataField {
    const EVERY = 240; // Sekunden zwischen zwei Lebenszeichen, der Server wartet 15 Minuten
    const RETRY = 20; // nach einem Fehler, etwa ohne Handy in der Nähe
    private var _start as Number? = null;
    private var _next as Number = 0;
    private var _waiting as Boolean = false;
    private var _text as String = "--";

    function initialize() {
        SimpleDataField.initialize();
        label = "Showed Up";
    }

    function onTimerStart() as Void {
        if (_start == null) { _start = Time.now().value(); _next = 0; }
    }
    function onTimerStop() as Void { Application.Storage.setValue("end", Time.now().value()); }
    function onTimerReset() as Void { _start = null; _text = "--"; }

    // Läuft einmal pro Sekunde, auch in der Pause
    function compute(info as Activity.Info) as Numeric or Duration or String or Null {
        var start = _start;
        var now = Time.now().value();
        if (start != null && !_waiting && now >= _next) { send(start, now); }
        return _text;
    }

    private function send(start as Number, now as Number) as Void {
        var sport = 0;
        var sub = 0;
        var profile = Activity.getProfileInfo();
        if (profile != null) {
            sport = profile.sport as Number;
            if (profile.subSport != null) { sub = profile.subSport as Number; }
        }
        _next = now + RETRY;
        if (!System.getDeviceSettings().phoneConnected) { _text = "Kein Handy"; return; }
        _waiting = Sender.post({ "event" => "live", "sport" => sport, "sub" => sub, "ago" => now - start }, method(:onSent));
        if (!_waiting) { _text = "Code fehlt"; }
    }

    function onSent(code as Number, data as Dictionary or String or Null) as Void {
        _waiting = false;
        if (code == 200) {
            _text = "Live";
            _next = Time.now().value() + EVERY;
        } else {
            _text = code == 401 ? "Code falsch" : "Fehler " + code;
        }
    }
}
