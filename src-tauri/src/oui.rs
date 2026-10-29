//! Offline IEEE OUI vendor prefix database (37,429 prefixes).
//! Embedded at compile time so the app is a single self-contained binary.

use once_cell::sync::Lazy;
use std::collections::HashMap;

static RAW: &str = include_str!("../data/oui.json");

static TABLE: Lazy<HashMap<String, String>> = Lazy::new(|| {
    let parsed: Vec<(String, String)> = serde_json::from_str(RAW).unwrap_or_default();
    parsed
        .into_iter()
        .map(|(k, v)| (k.to_uppercase(), titlecase(&v)))
        .collect()
});

/// `guangdong oppo telecommunications corp,ltd` -> `Guangdong Oppo Telecommunications Corp,Ltd`
fn titlecase(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    let mut at_word_start = true;
    for ch in s.chars() {
        if at_word_start && ch.is_alphabetic() {
            for u in ch.to_uppercase() {
                out.push(u);
            }
            at_word_start = false;
        } else {
            out.push(ch);
            at_word_start = ch == ' ' || ch == '(' || ch == '/';
        }
    }
    out
}

pub fn vendor_for_oui(key: &str) -> Option<&'static str> {
    TABLE.get(&key.to_uppercase()).map(|s| s.as_str())
}

/// True for a locally-administered address (the U/L bit is set).
///
/// Android 10+, iOS 14+ and modern Windows randomize the MAC per network by
/// design, so these prefixes are not registered with the IEEE and no OUI table
/// anywhere can map them to a manufacturer.
pub fn is_local_mac(m: &crate::net::Mac) -> bool {
    m[0] & 0x02 != 0
}

/// Recognises phone and TV brands from a hostname or DHCP vendor class.
///
/// The naming is what the device announced on the network, so this is evidence,
/// not a guess: `galaxy-a7-2018` is a Samsung name, `Redmi-Note-12` is Xiaomi.
pub fn brand_from_name(name: &str) -> Option<&'static str> {
    let n = name.to_lowercase();
    let rules: &[(&[&str], &str)] = &[
        (&["galaxy", "samsung", "sm-g", "sm-a", "sm-t", "sm-m", "sm-s", "sm-n", "sm-f"], "Samsung"),
        (&["redmi", "xiaomi", "poco", "mi-", "-mi-", "m2007", "m2101", "2201", "2207", "2302"], "Xiaomi"),
        (&["oppo", "cph1", "cph2", "cph3", "find-x", "reno"], "Oppo"),
        (&["realme", "rmx"], "Realme"),
        (&["infinix", "x681", "x682", "x68", "x65", "x66", "x67", "smart-", "hot-", "note-"], "Infinix"),
        (&["itel", "w6", "l6", "a6", "c6"], "Itel"),
        (&["vivo", "v20", "v21", "v22", "v23", "iqoo"], "Vivo"),
        (&["oneplus", "nord"], "OnePlus"),
        (&["huawei", "honor"], "Huawei"),
        (&["pixel", "chromecast", "nest", "google"], "Google"),
        (&["iphone", "ipad", "macbook", "apple", "imac"], "Apple"),
        (&["tecno", "camon", "spark", "pova"], "Tecno"),
        (&["lenovo"], "Lenovo"),
        (&["asus", "zenfone", "rog"], "Asus"),
        (&["nokia"], "Nokia"),
        (&["zte"], "Zte"),
        (&["lg-", "lg_"], "LG"),
        (&["sony", "xperia"], "Sony"),
        (&["motorola", "moto"], "Motorola"),
    ];

    for (needles, brand) in rules {
        if needles.iter().any(|needle| n.contains(needle)) {
            return Some(brand);
        }
    }
    None
}

/// Best-effort manufacturer for a device, in decreasing order of evidence:
///
/// 1. the IEEE OUI table, when the adapter uses its burned-in address;
/// 2. the brand named in the hostname the device itself announced;
/// 3. nothing -- the caller shows a neutral label rather than a wrong vendor.
pub fn vendor_for(mac: &crate::net::Mac, hostname: &str) -> Option<String> {
    if !is_local_mac(mac) {
        if let Some(v) = vendor_for_oui(&crate::net::oui_key(mac)) {
            return Some(v.to_string());
        }
    }
    if !hostname.is_empty() {
        if let Some(brand) = brand_from_name(hostname) {
            return Some(brand.to_string());
        }
    }
    None
}

pub fn table_len() -> usize {
    TABLE.len()
}

/// Heuristic device-class label derived from the vendor string, used by the UI
/// to display contextual device category icons (phone, pc, router, iot, printer).
pub fn device_kind(vendor: &str) -> &'static str {
    let v = vendor.to_lowercase();
    const PHONE: &[&str] = &[
        "samsung", "xiaomi", "huawei", "oppo", "vivo", "oneplus", "realme", "apple",
        "motorola", "nokia", "infinix", "tecno", "honor", "lenovo", "lg electronics",
        "sony", "htc", "meizu", "asus",
    ];
    // ZTE and Fiberhome reach most homes as the ISP's ONT/gateway, not as a
    // handset: on this LAN the ZTE address *is* the router.
    const NETWORK: &[&str] = &[
        "cisco", "tp-link", "d-link", "netgear", "ubiquiti", "aruba", "juniper",
        "mikrotik", "ruijie", "fiberhome", "sagemcom", "technicolor", "ruckus",
        "linksys", "totolink", "tenda", "mercury", "huawei device", "zte",
        "nokia shanghai bell", "calix", "adtran", "actiontec", "sercomm",
    ];
    const IOT: &[&str] = &[
        "espressif", "tuya", "shenzhen", "broadlink", "sonoff", "raspberry", "philips",
        "roku", "amazon", "google", "nest", "sonos", "ring", "wyze", "anker", "belkin",
    ];
    const COMPUTER: &[&str] = &[
        "intel", "dell", "hewlett", "hp inc", "micro-star", "asrock", "gigabyte",
        "micro-star intl", "lenovo", "acer", "toshiba", "fujitsu", "vmware", "parallels",
    ];

    if NETWORK.iter().any(|k| v.contains(k)) {
        "router"
    } else if IOT.iter().any(|k| v.contains(k)) {
        "iot"
    } else if PHONE.iter().any(|k| v.contains(k)) {
        "phone"
    } else if COMPUTER.iter().any(|k| v.contains(k)) {
        "computer"
    } else {
        "device"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn table_is_loaded() {
        assert!(table_len() > 30_000, "oui table too small: {}", table_len());
        assert_eq!(vendor_for_oui("286FB9").unwrap().to_lowercase(), "nokia shanghai bell");
    }

    #[test]
    fn classifies_vendors() {
        assert_eq!(device_kind("Xiaomi Communications"), "phone");
        assert_eq!(device_kind("TP-LINK TECHNOLOGIES"), "router");
        assert_eq!(device_kind("Espressif Inc."), "iot");
        // ISP gateways reach homes under these names, not as handsets.
        assert_eq!(device_kind("zte"), "router");
        assert_eq!(device_kind("Nokia Shanghai Bell"), "router");
    }

    #[test]
    fn recognizes_randomized_macs() {
        // Real addresses captured from a LAN whose phones use per-network
        // randomization: all five prefixes resolve to no manufacturer, so the
        // UI must not pretend they are vendor-less hardware.
        for mac in ["F2:07:28:5E:BE:1A", "6E:75:5E:CE:F9:B9", "06:50:3F:4B:BD:11"] {
            let m = crate::net::parse_mac(mac).unwrap();
            assert!(is_local_mac(&m), "{mac} should be locally administered");
            assert_eq!(vendor_for_oui(&crate::net::oui_key(&m)), None);
        }
        // Burned-in addresses are not local.
        assert!(!is_local_mac(&crate::net::parse_mac("64:13:6C:26:9B:16").unwrap()));
    }

    #[test]
    fn names_brands_from_real_hostnames() {
        assert_eq!(brand_from_name("galaxy-a7-2018"), Some("Samsung"));
        assert_eq!(brand_from_name("oppo-f11-pro"), Some("Oppo"));
        assert_eq!(brand_from_name("infinix-smart-6"), Some("Infinix"));
        assert_eq!(brand_from_name("itel-c671l"), Some("Itel"));
        assert_eq!(brand_from_name("Redmi-Note-12"), Some("Xiaomi"));
        assert_eq!(brand_from_name("DESKTOP-J4GNPNI"), None);
    }

    #[test]
    fn vendor_prefers_oui_then_hostname() {
        // Burned-in gateway address: the OUI table answers.
        let gw = crate::net::parse_mac("64:13:6C:26:9B:16").unwrap();
        assert_eq!(vendor_for(&gw, "").unwrap().to_lowercase(), "zte");

        // Randomized phone: the announced hostname is the only evidence.
        let phone = crate::net::parse_mac("86:E9:C4:49:95:10").unwrap();
        assert_eq!(vendor_for(&phone, "galaxy-a7-2018").as_deref(), Some("Samsung"));

        // Nothing known: report nothing instead of inventing a vendor.
        let unknown = crate::net::parse_mac("8E:3D:B0:84:16:49").unwrap();
        assert_eq!(vendor_for(&unknown, "Android-abc123"), None);
    }
}
