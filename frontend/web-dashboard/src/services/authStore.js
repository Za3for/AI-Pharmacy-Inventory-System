let accessToken = null;
let user = null;

export const setSession = (token, userData) => {
  accessToken = token;
  user = userData;
};

export const getToken = () => accessToken;
export const getUser = () => user;

export const clearSession = () => {
  accessToken = null;
  user = null;
};