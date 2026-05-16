const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const User = require('../models/User');
const jwt = require('jsonwebtoken')



passport.serializeUser((user, done) => {
    done(null, user);
});
passport.deserializeUser(function (user, done) {
    done(null, user);
});

passport.use(
    new GoogleStrategy(
        {
            
            clientID: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            callbackURL: "https://api.purifyx.ai/auth/callback",
            passReqToCallback: true,
        },
       async function (request, accessToken, refreshToken, profile, done) {
        
            const userExist = await User.findOne({googleId:profile.id});
            if(!userExist){
                await User.create({
                    googleId: profile.id,
                    name: profile.displayName,
                    email: profile.emails[0].value,
                    profileImage:profile.photos[0].value
                   
                    
                })
            };
            
            return done(null, userExist);
        }
    )
);
