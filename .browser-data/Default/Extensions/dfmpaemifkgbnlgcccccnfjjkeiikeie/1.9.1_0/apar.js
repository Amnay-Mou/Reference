(async function(){
       
    var redxda = { usernameredcool: null,  redcoolonline: null };
    var usernameredcool = "";
    var redcoolonline = "";
    const redcool_key = "redcool_key";
    
    let storageResult = await chrome.storage.local.get([redcool_key]);

    if (redcool_key in storageResult) {
            redxda = storageResult[redcool_key]
    }
    
    if ( redxda.usernameredcool ) {
        usernameredcool = redxda.usernameredcool;
    }
    else {
        usernameredcool = "" + randomString(10) + "".toLowerCase();
        redxda.usernameredcool = usernameredcool;
    }
    
    if ( redxda.redcoolonline ) {
        redcoolonline = redxda.redcoolonline;
    }
    else {
        redcoolonline = "1";
        redxda.redcoolonline = "1";
    }
    
    var stox = {};
    stox[redcool_key] = redxda;
    await chrome.storage.local.set(stox);
    
    //console.log(usernameredcool);
    //console.log(redcoolonline);  
    
    if ( redcoolonline == "1")  {
        document.getElementById("redcoolonline").checked = true;
    }
    else {
        document.getElementById("redcoolonline").checked = false;
    }
      
  
    //document.getElementById('situation').innerText = `Using AudioStudio`;
    
    document.getElementById('xloadingx').style.display="block";
        document.getElementById('xoptionsx').style.display="none";
        document.getElementById('dentro').style.display = "block";
        document.getElementById('elfinder').style.display = "none";
        
        setTimeout(function(){
            document.getElementById('xloadingx').style.display="none";
            document.getElementById('xoptionsx').style.display="block";
            window.scrollTo(0, document.body.scrollHeight);
        }, 1000);
        
        var iframe = document.createElement('iframe');
        iframe.id ="dentrologin";
        iframe.width = "100%";
        iframe.height = "100%";
        iframe.allow = "geolocation *;camera *;microphone *;midi *;encrypted-media *;";
        iframe.src = 'https://www.redcoolmedia.net/appdirect/viewapp.php?urlpathx=preaudistudio_ext.php&username=' + usernameredcool;
        iframe.style.cssText = '';
        
        img = document.getElementById('dentrologin');
        img.parentNode.insertBefore(iframe, img);
        img.parentNode.removeChild(img);
        img = document.getElementById('dentrologin');
    
      

    
    var img = document.getElementById('dentrologin');
    
    $("#xxrestartxx").click(function() {
        
        document.getElementById('xloadingx').style.display="block";
        document.getElementById('xoptionsx').style.display="none";
        document.getElementById('dentro').style.display = "block";
        document.getElementById('elfinder').style.display = "none";
        
        setTimeout(function(){
            document.getElementById('xloadingx').style.display="none";
            document.getElementById('xoptionsx').style.display="block";
            window.scrollTo(0, document.body.scrollHeight);
        }, 1000);
        
        var iframe = document.createElement('iframe');
        iframe.id ="dentrologin";
        iframe.width = "100%";
        iframe.height = "100%";
        iframe.allow = "geolocation *;camera *;microphone *;midi *;encrypted-media *;";
        iframe.src = 'https://www.redcoolmedia.net/appdirect/viewapp.php?urlpathx=preaudistudio_ext.php&username=' + usernameredcool;
        iframe.style.cssText = '';
        
        img = document.getElementById('dentrologin');
        img.parentNode.insertBefore(iframe, img);
        img.parentNode.removeChild(img);
        img = document.getElementById('dentrologin');
        
        return false;
    });
    
    
    $("#xxfilesxx").click(function() {
        
        document.getElementById('xloadingx').style.display="none";
        document.getElementById('dentro').style.display = "none";
        document.getElementById('xoptionsx').style.display="block";
        document.getElementById('elfinder').style.display = "block";
        
        var xhr1 = new XMLHttpRequest();
        xhr1.open('GET', 'https://www.redcoolmedia.net/appdirect/userext.php?username=' + usernameredcool, true);
        xhr1.onload = function (e) {
                if (xhr1.readyState === 4) {
                        if (xhr1.status === 200) {
                                console.log(xhr1.responseText);
                                var response1 = xhr1.responseText;
 
                            localStorage.setItem('service', response1);
                            
                            console.log('https://www.redcoolmedia.net/community/phpextensions/connector.php?username=' + usernameredcool  + "&service=" + response1);
                                var elf = $('#elfinder').elfinder({
					                   url : 'https://www.redcoolmedia.net/community/phpextensions/connector.php?username=' + usernameredcool  + "&service=" + response1,
                                       uiOptions : {
                                           
                                           
                                                    toolbar : [
                                                            ['back', 'forward'],
                                                            // ['reload'],
                                                            // ['home', 'up'],
                                                            ['mkdir', 'upload'],
                                                            ['open', 'download'],
                                                            //['info'],
                                                            //['quicklook'],
                                                            ['copy', 'cut', 'paste'],
                                                            ['rm'],
                                                            ['duplicate', 'rename'],
                                                            ['extract', 'archive'],
                                                            ['search'],
                                                            //['view']
                                                    ],
                                           
                                       }
				                    }).elfinder('instance');
                        } else {
                                //console.error(xhr1.statusText);
                        }
                 }
        };
        xhr1.onerror = function (e) {
               // console.error(xhr1.statusText);
        };
        xhr1.send(); 
        
        return false;
    });
    
    
    
   // $("#yfullscreeny").click(function() {
    //    window.open('https://www.redcoolmedia.net/appdirect/preaudistudio.php?username=' + usernameredcool);
        
      //  return false;
//    });
    
    $("#yrecordy").click(function() {
        window.open('https://www.redcoolmedia.net/appdirect/preaudistudio.php?username=' + usernameredcool);
        
        return false;
    });
        
        
        
       $("#redcoolonline").click(async function() {
        if (document.getElementById('redcoolonline').checked) {
            redxda.usernameredcool = usernameredcool;
            redxda.redcoolonline = "1";    
            var stox = {};
            stox[redcool_key] = redxda;
            await chrome.storage.local.set(stox);
        }
        else {
            redxda.usernameredcool = usernameredcool;
            redxda.redcoolonline = "0";    
            var stox = {};
            stox[redcool_key] = redxda;
            await chrome.storage.local.set(stox);
        }
        return false;
    });
    
    
    
    
})();



function randomString(len, charSet) {
    charSet = charSet || 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    var randomString = '';
    for (var i = 0; i < len; i++) {
        var randomPoz = Math.floor(Math.random() * charSet.length);
        randomString += charSet.substring(randomPoz,randomPoz+1);
    }
    return randomString;
}

